// Drains the outbox. Each job pushes the current state of its aggregate to Shopify,
// so running a job twice, or an old job after a newer one, is harmless.
import type { PrismaClient, SyncJob } from "@prisma/client";
import { toBundleConfiguration } from "../../domain/bundle";
import { toFunctionConfiguration } from "../../domain/pricing-rule";
import {
  PermanentAdminError,
  RetryableAdminError,
  ThrottledAdminError,
  type AdminGateway,
} from "../admin/gateway";
import { log } from "../observability/log.server";
import { metrics } from "../observability/metrics.server";
import { toRuleInput } from "../rules.server";

export const MAX_ATTEMPTS = 8;
const LOCK_SECONDS = 60;

export type GatewayFor = (shopDomain: string) => Promise<AdminGateway>;

/** 2^n seconds with full jitter, capped at 10 minutes. */
export function backoffMs(attempt: number, random = Math.random): number {
  const cap = Math.min(600_000, 1000 * 2 ** attempt);
  return Math.floor(random() * cap);
}

export function createWorker(db: PrismaClient, gatewayFor: GatewayFor) {
  async function claim(limit: number): Promise<SyncJob[]> {
    // SKIP LOCKED: many workers can run; each job goes to exactly one of them.
    // A job whose worker died is picked up again when its lock expires.
    return db.$queryRaw<SyncJob[]>`
      UPDATE "SyncJob" SET status = 'RUNNING', "lockedUntil" = now() + make_interval(secs => ${LOCK_SECONDS}),
             attempts = attempts + 1
      WHERE id IN (
        SELECT j.id FROM "SyncJob" j
        JOIN "Shop" s ON s.domain = j."shopDomain"
        WHERE ((j.status = 'PENDING' AND j."runAfter" <= now())
            OR (j.status = 'RUNNING' AND j."lockedUntil" < now()))
          AND (s."syncPausedUntil" IS NULL OR s."syncPausedUntil" <= now())
        ORDER BY j."runAfter"
        LIMIT ${limit}
        FOR UPDATE OF j SKIP LOCKED
      )
      RETURNING *`;
  }

  async function syncRule(job: SyncJob, gateway: AdminGateway) {
    // The push below sends the rule as it is now, so earlier queued syncs of this rule are covered.
    const readAt = new Date();
    await db.syncJob.updateMany({
      where: {
        kind: "RULE_SYNC",
        aggregateId: job.aggregateId,
        status: "PENDING",
        createdAt: { lte: readAt },
        id: { not: job.id },
      },
      data: {
        status: "DONE",
        finishedAt: new Date(),
        lastError: `superseded by ${job.id}`,
      },
    });
    const rule = await db.pricingRule.findUnique({
      where: { id: job.aggregateId },
      include: { tiers: true, targets: true, tags: true },
    });
    if (!rule) return;
    if (rule.deletedAt) {
      if (rule.shopifyDiscountId) {
        await gateway.deleteDiscount(rule.shopifyDiscountId);
        await db.pricingRule.update({
          where: { id: rule.id },
          data: { shopifyDiscountId: null },
        });
      }
      return;
    }
    if (rule.status === "DRAFT" && !rule.shopifyDiscountId) return; // nothing in Shopify yet
    const input = toRuleInput(rule);
    const config = toFunctionConfiguration(input);
    let discountId = rule.shopifyDiscountId;
    if (!discountId) {
      discountId = await gateway.createTierDiscount(rule.title, config);
      // Guard against a parallel duplicate: only the first writer stores its id.
      const stored = await db.pricingRule.updateMany({
        where: { id: rule.id, shopifyDiscountId: null },
        data: { shopifyDiscountId: discountId },
      });
      if (stored.count === 0) {
        await gateway.deleteDiscount(discountId);
        return;
      }
    } else {
      await gateway.updateTierDiscount(discountId, rule.title, config);
    }
    await gateway.setDiscountActive(discountId, rule.status === "ACTIVE");
  }

  /** What the theme block and checkout extension show: every active rule of the shop. */
  async function publishTierSummary(shopDomain: string, gateway: AdminGateway) {
    const active = await db.pricingRule.findMany({
      where: { shopDomain, status: "ACTIVE", deletedAt: null },
      include: { tiers: true, targets: true, tags: true },
      orderBy: { title: "asc" },
    });
    await gateway.setStorefrontSummary(
      "tiers",
      active.map((r) => toFunctionConfiguration(toRuleInput(r))),
    );
  }

  async function syncBundles(job: SyncJob, gateway: AdminGateway) {
    // Every sync queued before we read the bundles is covered by this run.
    const readAt = new Date();
    await db.syncJob.updateMany({
      where: {
        shopDomain: job.shopDomain,
        kind: "BUNDLE_SYNC",
        status: "PENDING",
        createdAt: { lte: readAt },
        id: { not: job.id },
      },
      data: {
        status: "DONE",
        finishedAt: new Date(),
        lastError: `superseded by ${job.id}`,
      },
    });
    const bundles = await db.bundle.findMany({
      where: { shopDomain: job.shopDomain, status: "ACTIVE", deletedAt: null },
      include: { components: true },
    });
    const config = toBundleConfiguration(
      bundles.map((b) => ({
        title: b.title,
        parentVariantId: b.parentVariantId,
        percentOff: Number(b.percentOff),
        components: b.components.map((c) => ({
          variantId: c.variantId,
          label: c.label,
          quantity: c.quantity,
        })),
      })),
    );
    const transform = await gateway.ensureCartTransform();
    await gateway.setBundleConfiguration(
      transform.id,
      config,
      transform.compareDigest,
    );
    await gateway.setStorefrontSummary(
      "bundles",
      bundles.map((b) => ({
        parentVariantId: b.parentVariantId,
        title: b.title,
        percentOff: Number(b.percentOff),
        components: b.components.map((c) => ({
          variantId: c.variantId,
          label: c.label,
          quantity: c.quantity,
        })),
      })),
    );
    await db.shop.update({
      where: { domain: job.shopDomain },
      data: { cartTransformId: transform.id },
    });
  }

  async function checkDeletedVariants(job: SyncJob, gateway: AdminGateway) {
    const bundles = await db.bundle.findMany({
      where: {
        shopDomain: job.shopDomain,
        deletedAt: null,
        status: { not: "BROKEN" },
      },
      include: { components: true },
    });
    const ids = [
      ...new Set(
        bundles.flatMap((b) => [
          b.parentVariantId,
          ...b.components.map((c) => c.variantId),
        ]),
      ),
    ];
    const existing = await gateway.existingIds(ids);
    const missing = ids.filter((id) => !existing.has(id));
    if (!missing.length) return;
    const { bundlesService } = await import("../bundles.server");
    await bundlesService(db).markBroken(job.shopDomain, missing);
  }

  type Outcome =
    { kind: "done" | "retry" | "dead" } | { kind: "throttled"; until: Date };

  /** Back to PENDING without using an attempt: rate limiting is not a failure. */
  async function release(ids: string[], until: Date) {
    if (!ids.length) return;
    await db.syncJob.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "PENDING",
        lockedUntil: null,
        attempts: { decrement: 1 },
        runAfter: until,
        lastError: "Waiting for the Shopify rate limit",
      },
    });
  }

  async function run(job: SyncJob): Promise<Outcome> {
    const started = performance.now();
    try {
      const gateway = await gatewayFor(job.shopDomain);
      if (job.kind === "RULE_SYNC") {
        await syncRule(job, gateway);
        await publishTierSummary(job.shopDomain, gateway);
      } else if (
        job.kind === "BUNDLE_SYNC" ||
        job.kind === "CART_TRANSFORM_ENSURE"
      )
        await syncBundles(job, gateway);
      else if (job.kind === "VARIANT_DELETED")
        await checkDeletedVariants(job, gateway);
      await db.syncJob.update({
        where: { id: job.id },
        data: {
          status: "DONE",
          finishedAt: new Date(),
          lockedUntil: null,
          lastError: null,
        },
      });
      metrics.jobs.inc({ kind: job.kind, outcome: "done" });
      log.info("job.done", {
        jobId: job.id,
        kind: job.kind,
        shop: job.shopDomain,
        attempts: job.attempts,
      });
      return { kind: "done" };
    } catch (err) {
      if (err instanceof ThrottledAdminError) {
        // Small jitter so the waiting jobs do not all hit the refilled bucket at the same instant
        const until = new Date(
          Date.now() +
            (err.retryAfterMs ?? 1000) +
            Math.floor(Math.random() * 250),
        );
        await release([job.id], until);
        // Pause the whole shop: no worker claims its jobs until the bucket has refilled.
        await db.$executeRaw`
          UPDATE "Shop" SET "syncPausedUntil" = GREATEST(COALESCE("syncPausedUntil", ${until}), ${until})
          WHERE domain = ${job.shopDomain}`;
        metrics.jobs.inc({ kind: job.kind, outcome: "throttled" });
        log.info("job.throttled", {
          jobId: job.id,
          kind: job.kind,
          shop: job.shopDomain,
          until: until.toISOString(),
        });
        return { kind: "throttled", until };
      }
      const message = err instanceof Error ? err.message : String(err);
      // Only a rejection by Shopify is final; anything else (bugs included) retries with backoff until MAX_ATTEMPTS.
      const permanent = err instanceof PermanentAdminError;
      const dead = permanent || job.attempts >= MAX_ATTEMPTS;
      const delay =
        err instanceof RetryableAdminError && err.retryAfterMs !== undefined
          ? Math.max(err.retryAfterMs, backoffMs(job.attempts))
          : backoffMs(job.attempts);
      await db.syncJob.update({
        where: { id: job.id },
        data: dead
          ? {
              status: "DEAD",
              lockedUntil: null,
              lastError: message,
              finishedAt: new Date(),
            }
          : {
              status: "PENDING",
              lockedUntil: null,
              lastError: message,
              runAfter: new Date(Date.now() + delay),
            },
      });
      metrics.jobs.inc({ kind: job.kind, outcome: dead ? "dead" : "retry" });
      log[dead ? "error" : "warn"](dead ? "job.dead" : "job.retry", {
        jobId: job.id,
        kind: job.kind,
        shop: job.shopDomain,
        attempts: job.attempts,
        error: message,
        retryInMs: dead ? undefined : delay,
      });
      return { kind: dead ? "dead" : "retry" };
    } finally {
      metrics.jobSeconds.observe(
        { kind: job.kind },
        (performance.now() - started) / 1000,
      );
    }
  }

  return {
    claim,
    run,
    /** Claims and runs one batch; returns how many jobs ran. */
    async tick(batch = 10) {
      const jobs = await claim(batch);
      // One shop's jobs run in order; different shops run in parallel.
      const byShop = Map.groupBy(jobs, (j) => j.shopDomain);
      await Promise.all(
        [...byShop.values()].map(async (list) => {
          // Each job pushes current state: one run per aggregate covers every job for it in the batch
          // (all bundle syncs of the shop; all syncs of one rule).
          const lastFor = new Map<string, SyncJob>();
          for (const j of list) {
            if (j.kind === "BUNDLE_SYNC" || j.kind === "RULE_SYNC")
              lastFor.set(`${j.kind}:${j.aggregateId}`, j);
          }
          const superseded = list.filter((j) => {
            const keep = lastFor.get(`${j.kind}:${j.aggregateId}`);
            return keep !== undefined && keep !== j;
          });
          for (const j of superseded) {
            const keep = lastFor.get(`${j.kind}:${j.aggregateId}`)!;
            await db.syncJob.update({
              where: { id: j.id },
              data: {
                status: "DONE",
                finishedAt: new Date(),
                lockedUntil: null,
                lastError: `superseded by ${keep.id}`,
              },
            });
          }
          const queue = list.filter((j) => !superseded.includes(j));
          for (let i = 0; i < queue.length; i++) {
            const outcome = await run(queue[i]);
            if (outcome.kind === "throttled") {
              // The shop's bucket is empty: the rest of its batch would only be throttled too.
              await release(
                queue.slice(i + 1).map((j) => j.id),
                outcome.until,
              );
              break;
            }
          }
        }),
      );
      return jobs.length;
    },
    /** DLQ replay from the admin: a DEAD job gets a fresh set of attempts. */
    retryDead(shopDomain: string, id: string) {
      return db.syncJob.updateMany({
        where: { id, shopDomain, status: "DEAD" },
        data: {
          status: "PENDING",
          attempts: 0,
          runAfter: new Date(),
          lastError: null,
          finishedAt: null,
        },
      });
    },
  };
}
