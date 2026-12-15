// Pricing rule use cases. One transaction per change: rule rows, audit entry, outbox job.
import type { Prisma, PrismaClient, RuleStatus } from "@prisma/client";
import {
  normalizeTags,
  validateRule,
  type PricingRuleInput,
} from "../domain/pricing-rule";
import {
  ConflictError,
  NotFoundError,
  PlanLimitError,
  ValidationError,
} from "./errors";
import { limitsFor } from "./plans";
import { enqueue } from "./sync/outbox.server";

const include = {
  tiers: { orderBy: { minQuantity: "asc" as const } },
  targets: { orderBy: { label: "asc" as const } },
  tags: { orderBy: { tag: "asc" as const } },
};

export type RuleView = Awaited<ReturnType<typeof getRule>>;

export function rulesService(db: PrismaClient) {
  async function ensureShop(shopDomain: string) {
    return db.shop.upsert({
      where: { domain: shopDomain },
      create: { domain: shopDomain },
      update: {},
    });
  }

  /** Runs inside the transaction with the shop row locked, so parallel activations cannot pass the limit together. */
  async function assertActiveRuleLimit(
    tx: Prisma.TransactionClient,
    shopDomain: string,
    excludingId?: string,
  ) {
    const [shop] = await tx.$queryRaw<
      { plan: "NONE" | "STARTER" | "GROWTH" }[]
    >`
      SELECT plan FROM "Shop" WHERE domain = ${shopDomain} FOR UPDATE`;
    const active = await tx.pricingRule.count({
      where: {
        shopDomain,
        status: "ACTIVE",
        deletedAt: null,
        ...(excludingId ? { id: { not: excludingId } } : {}),
      },
    });
    const { activeRules } = limitsFor(shop?.plan ?? "NONE");
    if (active >= activeRules) {
      throw new PlanLimitError(
        activeRules === 0
          ? "Choose a plan to turn on pricing rules."
          : `Your plan allows ${activeRules} active rules. Pause one or upgrade.`,
      );
    }
  }

  return {
    list(shopDomain: string) {
      return db.pricingRule.findMany({
        where: { shopDomain, deletedAt: null },
        include,
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      });
    },

    get: (shopDomain: string, id: string) => getRule(db, shopDomain, id),

    async save(
      shopDomain: string,
      actor: string,
      input: PricingRuleInput & { status: RuleStatus },
      existing?: { id: string; version: number },
    ) {
      const errors = validateRule(input);
      if (Object.keys(errors).length) throw new ValidationError(errors);
      await ensureShop(shopDomain);

      return db.$transaction(async (tx) => {
        if (input.status === "ACTIVE")
          await assertActiveRuleLimit(tx, shopDomain, existing?.id);
        const children = {
          tiers: {
            create: input.tiers.map((t) => ({
              minQuantity: t.minQuantity,
              percentOff: t.percentOff,
            })),
          },
          targets: {
            create: input.targets.map((t) => ({
              kind: t.kind,
              gid: t.gid,
              label: t.label,
            })),
          },
          tags: {
            create: normalizeTags(input.customerTags).map((tag) => ({ tag })),
          },
        };
        let rule;
        if (existing) {
          // Optimistic lock: only the version the user loaded can be replaced.
          const updated = await tx.pricingRule.updateMany({
            where: {
              id: existing.id,
              shopDomain,
              version: existing.version,
              deletedAt: null,
            },
            data: {
              title: input.title.trim(),
              eligibility: input.eligibility,
              status: input.status,
              version: { increment: 1 },
            },
          });
          if (updated.count === 0) {
            const found = await tx.pricingRule.findFirst({
              where: { id: existing.id, shopDomain, deletedAt: null },
            });
            throw found ? new ConflictError() : new NotFoundError("Rule");
          }
          await tx.priceTier.deleteMany({ where: { ruleId: existing.id } });
          await tx.ruleTarget.deleteMany({ where: { ruleId: existing.id } });
          await tx.ruleCustomerTag.deleteMany({
            where: { ruleId: existing.id },
          });
          rule = await tx.pricingRule.update({
            where: { id: existing.id },
            data: children,
            include,
          });
        } else {
          rule = await tx.pricingRule.create({
            data: {
              shopDomain,
              title: input.title.trim(),
              eligibility: input.eligibility,
              status: input.status,
              ...children,
            },
            include,
          });
        }
        await tx.auditLog.create({
          data: {
            shopDomain,
            actor,
            action: existing ? "rule.updated" : "rule.created",
            entity: "PricingRule",
            entityId: rule.id,
            detail: {
              status: rule.status,
              version: rule.version,
              tiers: input.tiers.length,
            },
          },
        });
        await enqueue(tx, shopDomain, "RULE_SYNC", rule.id, rule.version);
        return rule;
      });
    },

    async setStatus(
      shopDomain: string,
      actor: string,
      id: string,
      version: number,
      status: RuleStatus,
    ) {
      return db.$transaction(async (tx) => {
        if (status === "ACTIVE")
          await assertActiveRuleLimit(tx, shopDomain, id);
        const updated = await tx.pricingRule.updateMany({
          where: { id, shopDomain, version, deletedAt: null },
          data: { status, version: { increment: 1 } },
        });
        if (updated.count === 0) throw new ConflictError();
        const rule = await tx.pricingRule.findUniqueOrThrow({ where: { id } });
        await tx.auditLog.create({
          data: {
            shopDomain,
            actor,
            action: `rule.${status.toLowerCase()}`,
            entity: "PricingRule",
            entityId: id,
          },
        });
        await enqueue(tx, shopDomain, "RULE_SYNC", id, rule.version);
        return rule;
      });
    },

    /** Soft delete: the row stays for the audit trail; the worker removes the Shopify discount. */
    async remove(shopDomain: string, actor: string, id: string) {
      return db.$transaction(async (tx) => {
        const rule = await tx.pricingRule.findFirst({
          where: { id, shopDomain, deletedAt: null },
        });
        if (!rule) throw new NotFoundError("Rule");
        const deleted = await tx.pricingRule.update({
          where: { id },
          data: { deletedAt: new Date(), version: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            shopDomain,
            actor,
            action: "rule.deleted",
            entity: "PricingRule",
            entityId: id,
          },
        });
        await enqueue(tx, shopDomain, "RULE_SYNC", id, deleted.version);
      });
    },
  };
}

async function getRule(db: PrismaClient, shopDomain: string, id: string) {
  const rule = await db.pricingRule.findFirst({
    where: { id, shopDomain, deletedAt: null },
    include,
  });
  if (!rule) throw new NotFoundError("Rule");
  return rule;
}

/** Map a stored rule back to the domain input (for the function configuration and the form). */
export function toRuleInput(
  rule: NonNullable<Awaited<ReturnType<typeof getRule>>>,
): PricingRuleInput {
  return {
    title: rule.title,
    eligibility: rule.eligibility,
    customerTags: rule.tags.map((t) => t.tag),
    targets: rule.targets.map((t) => ({
      kind: t.kind,
      gid: t.gid,
      label: t.label,
    })),
    tiers: rule.tiers.map((t) => ({
      minQuantity: t.minQuantity,
      percentOff: Number(t.percentOff),
    })),
  };
}
