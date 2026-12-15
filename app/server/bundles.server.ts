// Bundle use cases. All active bundles of a shop form one cart transform
// configuration, so every change queues one BUNDLE_SYNC for the shop.
import type { BundleStatus, Prisma, PrismaClient } from "@prisma/client";
import { validateBundle, type BundleInput } from "../domain/bundle";
import {
  ConflictError,
  NotFoundError,
  PlanLimitError,
  ValidationError,
} from "./errors";
import { limitsFor } from "./plans";
import { enqueue } from "./sync/outbox.server";

const include = { components: { orderBy: { label: "asc" as const } } };

export function bundlesService(db: PrismaClient) {
  async function assertActiveBundleLimit(
    tx: Prisma.TransactionClient,
    shopDomain: string,
    excludingId?: string,
  ) {
    const [shop] = await tx.$queryRaw<
      { plan: "NONE" | "STARTER" | "GROWTH" }[]
    >`
      SELECT plan FROM "Shop" WHERE domain = ${shopDomain} FOR UPDATE`;
    const active = await tx.bundle.count({
      where: {
        shopDomain,
        status: "ACTIVE",
        deletedAt: null,
        ...(excludingId ? { id: { not: excludingId } } : {}),
      },
    });
    const { activeBundles } = limitsFor(shop?.plan ?? "NONE");
    if (active >= activeBundles) {
      throw new PlanLimitError(
        activeBundles === 0
          ? "Choose a plan to turn on bundles."
          : `Your plan allows ${activeBundles} active bundles. Turn one off or upgrade.`,
      );
    }
  }

  async function bumpShopSync(
    tx: Prisma.TransactionClient,
    shopDomain: string,
    reason: string,
  ) {
    await enqueue(
      tx,
      shopDomain,
      "BUNDLE_SYNC",
      shopDomain,
      `${reason}:${Date.now()}`,
    );
  }

  return {
    list(shopDomain: string) {
      return db.bundle.findMany({
        where: { shopDomain, deletedAt: null },
        include,
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      });
    },

    async get(shopDomain: string, id: string) {
      const bundle = await db.bundle.findFirst({
        where: { id, shopDomain, deletedAt: null },
        include,
      });
      if (!bundle) throw new NotFoundError("Bundle");
      return bundle;
    },

    async save(
      shopDomain: string,
      actor: string,
      input: BundleInput & { status: Exclude<BundleStatus, "BROKEN"> },
      existing?: { id: string; version: number },
    ) {
      const errors = validateBundle(input);
      if (Object.keys(errors).length) throw new ValidationError(errors);
      await db.shop.upsert({
        where: { domain: shopDomain },
        create: { domain: shopDomain },
        update: {},
      });

      return db.$transaction(async (tx) => {
        if (input.status === "ACTIVE")
          await assertActiveBundleLimit(tx, shopDomain, existing?.id);
        const clash = await tx.bundle.findFirst({
          where: {
            shopDomain,
            parentVariantId: input.parentVariantId,
            deletedAt: null,
            ...(existing ? { id: { not: existing.id } } : {}),
          },
        });
        if (clash)
          throw new ValidationError({
            parentVariantId: `Already used by "${clash.title}"`,
          });

        const components = {
          create: input.components.map((c) => ({
            variantId: c.variantId,
            label: c.label,
            quantity: c.quantity,
          })),
        };
        let bundle;
        if (existing) {
          const updated = await tx.bundle.updateMany({
            where: {
              id: existing.id,
              shopDomain,
              version: existing.version,
              deletedAt: null,
            },
            data: {
              title: input.title.trim(),
              parentVariantId: input.parentVariantId,
              percentOff: input.percentOff,
              status: input.status,
              version: { increment: 1 },
            },
          });
          if (updated.count === 0) {
            const found = await tx.bundle.findFirst({
              where: { id: existing.id, shopDomain, deletedAt: null },
            });
            throw found ? new ConflictError() : new NotFoundError("Bundle");
          }
          await tx.bundleComponent.deleteMany({
            where: { bundleId: existing.id },
          });
          bundle = await tx.bundle.update({
            where: { id: existing.id },
            data: { components },
            include,
          });
        } else {
          bundle = await tx.bundle.create({
            data: {
              shopDomain,
              title: input.title.trim(),
              parentVariantId: input.parentVariantId,
              percentOff: input.percentOff,
              status: input.status,
              components,
            },
            include,
          });
        }
        await tx.auditLog.create({
          data: {
            shopDomain,
            actor,
            action: existing ? "bundle.updated" : "bundle.created",
            entity: "Bundle",
            entityId: bundle.id,
            detail: {
              status: bundle.status,
              version: bundle.version,
              components: input.components.length,
            },
          },
        });
        await bumpShopSync(
          tx,
          shopDomain,
          `bundle:${bundle.id}:${bundle.version}`,
        );
        return bundle;
      });
    },

    async remove(shopDomain: string, actor: string, id: string) {
      return db.$transaction(async (tx) => {
        const bundle = await tx.bundle.findFirst({
          where: { id, shopDomain, deletedAt: null },
        });
        if (!bundle) throw new NotFoundError("Bundle");
        await tx.bundle.update({
          where: { id },
          data: { deletedAt: new Date(), version: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            shopDomain,
            actor,
            action: "bundle.deleted",
            entity: "Bundle",
            entityId: id,
          },
        });
        await bumpShopSync(tx, shopDomain, `bundle-deleted:${id}`);
      });
    },

    /** A product was deleted in Shopify: bundles that use any of its variants stop working. */
    async markBroken(shopDomain: string, variantIds: string[]) {
      if (!variantIds.length) return 0;
      return db.$transaction(async (tx) => {
        const affected = await tx.bundle.findMany({
          where: {
            shopDomain,
            deletedAt: null,
            status: { not: "BROKEN" },
            OR: [
              { parentVariantId: { in: variantIds } },
              { components: { some: { variantId: { in: variantIds } } } },
            ],
          },
        });
        for (const b of affected) {
          await tx.bundle.update({
            where: { id: b.id },
            data: { status: "BROKEN", version: { increment: 1 } },
          });
          await tx.auditLog.create({
            data: {
              shopDomain,
              actor: "shopify",
              action: "bundle.broken",
              entity: "Bundle",
              entityId: b.id,
              detail: { variantIds },
            },
          });
        }
        if (affected.length)
          await bumpShopSync(tx, shopDomain, `broken:${variantIds.join(",")}`);
        return affected.length;
      });
    },
  };
}
