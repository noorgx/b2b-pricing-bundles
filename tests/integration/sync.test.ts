// Services + outbox + worker on real Postgres, Shopify replaced by the schema-backed simulator.
import { beforeEach, describe, expect, it } from "vitest";
import type { PricingRuleInput } from "../../app/domain/pricing-rule";
import { toFunctionConfiguration } from "../../app/domain/pricing-rule";
import { bundlesService } from "../../app/server/bundles.server";
import {
  ConflictError,
  PlanLimitError,
  ValidationError,
} from "../../app/server/errors";
import { rulesService } from "../../app/server/rules.server";
import { enqueue } from "../../app/server/sync/outbox.server";
import {
  backoffMs,
  createWorker,
  MAX_ATTEMPTS,
} from "../../app/server/sync/worker.server";
import { db, gateway, resetAll, sim, simState, SHOP } from "./helpers";

const rules = rulesService(db);
const bundles = bundlesService(db);
const worker = createWorker(db, async () => gateway);

const wholesale: PricingRuleInput = {
  title: "Wholesale cafes",
  eligibility: "B2B_ONLY",
  customerTags: [],
  targets: [
    {
      kind: "COLLECTION",
      gid: "gid://shopify/Collection/501",
      label: "Coffee",
    },
  ],
  tiers: [
    { minQuantity: 10, percentOff: 5 },
    { minQuantity: 50, percentOff: 12.5 },
  ],
};

const kit = {
  title: "Espresso Starter Kit",
  parentVariantId: "gid://shopify/ProductVariant/10120",
  percentOff: 10,
  components: [
    {
      variantId: "gid://shopify/ProductVariant/10010",
      label: "House Espresso Blend 250 g",
      quantity: 2,
    },
    {
      variantId: "gid://shopify/ProductVariant/10080",
      label: "Steel Tamper 58 mm",
      quantity: 1,
    },
  ],
};

/** Runs jobs until the queue is empty (jobs scheduled for later are made due). */
async function drain() {
  for (let i = 0; i < 20; i++) {
    await db.syncJob.updateMany({
      where: { status: "PENDING" },
      data: { runAfter: new Date() },
    });
    if ((await worker.tick(50)) === 0) return;
  }
  throw new Error("queue did not drain");
}

beforeEach(() => resetAll("GROWTH"));

describe("pricing rules sync to Shopify discounts", () => {
  it("creates an automatic app discount whose metafield is the function configuration", async () => {
    const rule = await rules.save(SHOP, "test", {
      ...wholesale,
      status: "ACTIVE",
    });
    await drain();

    const stored = await db.pricingRule.findUniqueOrThrow({
      where: { id: rule.id },
    });
    const state = await simState();
    expect(state.discounts).toHaveLength(1);
    expect(state.discounts[0]).toMatchObject({
      discountId: stored.shopifyDiscountId,
      functionHandle: "tier-discount",
      discountClasses: ["PRODUCT"],
      status: "ACTIVE",
    });
    const mf = state.metafields.find(
      (m: { ownerId: string }) => m.ownerId === stored.shopifyDiscountId,
    );
    expect(mf).toMatchObject({
      namespace: "$app",
      key: "function-configuration",
      type: "json",
    });
    expect(JSON.parse(mf.value)).toEqual(toFunctionConfiguration(wholesale));
  });

  it("updates the configuration, pauses and deletes", async () => {
    const rule = await rules.save(SHOP, "test", {
      ...wholesale,
      status: "ACTIVE",
    });
    await drain();
    const updated = await rules.save(
      SHOP,
      "test",
      {
        ...wholesale,
        tiers: [{ minQuantity: 20, percentOff: 7 }],
        status: "ACTIVE",
      },
      { id: rule.id, version: rule.version },
    );
    await drain();
    let state = await simState();
    expect(JSON.parse(state.metafields[0].value).tiers).toEqual([
      { minQuantity: 20, percentOff: 7 },
    ]);

    await rules.setStatus(SHOP, "test", rule.id, updated.version, "PAUSED");
    await drain();
    state = await simState();
    expect(state.discounts[0].status).toBe("EXPIRED");

    await rules.remove(SHOP, "test", rule.id);
    await drain();
    state = await simState();
    expect(state.discounts).toHaveLength(0);
    expect(await db.auditLog.count({ where: { entityId: rule.id } })).toBe(4);
  });

  it("several queued edits of one rule cost one push to Shopify", async () => {
    let rule = await rules.save(SHOP, "test", {
      ...wholesale,
      status: "ACTIVE",
    });
    for (let pctOff = 6; pctOff <= 9; pctOff++) {
      rule = await rules.save(
        SHOP,
        "test",
        {
          ...wholesale,
          tiers: [{ minQuantity: 10, percentOff: pctOff }],
          status: "ACTIVE",
        },
        { id: rule.id, version: rule.version },
      );
    }
    await drain();
    const jobs = await db.syncJob.findMany();
    expect(jobs).toHaveLength(5);
    expect(
      jobs.filter((j) => j.lastError?.startsWith("superseded")),
    ).toHaveLength(4);
    const state = await simState();
    expect(
      JSON.parse(
        state.metafields.find(
          (m: { key: string; ownerId: string }) =>
            m.key === "function-configuration" &&
            m.ownerId.includes("Discount"),
        ).value,
      ).tiers,
    ).toEqual([{ minQuantity: 10, percentOff: 9 }]);
  });

  it("drafts are not sent to Shopify", async () => {
    await rules.save(SHOP, "test", { ...wholesale, status: "DRAFT" });
    await drain();
    expect((await simState()).discounts).toHaveLength(0);
  });

  it("rejects a save based on a stale version", async () => {
    const rule = await rules.save(SHOP, "test", {
      ...wholesale,
      status: "DRAFT",
    });
    await rules.save(
      SHOP,
      "a",
      { ...wholesale, title: "First edit", status: "DRAFT" },
      { id: rule.id, version: 1 },
    );
    await expect(
      rules.save(
        SHOP,
        "b",
        { ...wholesale, title: "Second edit", status: "DRAFT" },
        { id: rule.id, version: 1 },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect((await rules.get(SHOP, rule.id)).title).toBe("First edit");
  });

  it("validates before writing", async () => {
    await expect(
      rules.save(SHOP, "test", { ...wholesale, tiers: [], status: "DRAFT" }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await db.pricingRule.count()).toBe(0);
    expect(await db.syncJob.count()).toBe(0);
  });

  it("enforces the plan limit even for parallel activations", async () => {
    await resetAll("STARTER"); // 3 active rules
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        rules.save(SHOP, "test", {
          ...wholesale,
          title: `Rule ${i}`,
          status: "ACTIVE",
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(rejected.every((r) => r.reason instanceof PlanLimitError)).toBe(
      true,
    );
    expect(await db.pricingRule.count({ where: { status: "ACTIVE" } })).toBe(3);
  });

  it("without a plan nothing can be activated", async () => {
    await resetAll("NONE");
    await expect(
      rules.save(SHOP, "test", { ...wholesale, status: "ACTIVE" }),
    ).rejects.toThrow(/Choose a plan/);
  });
});

describe("bundles sync to the cart transform", () => {
  it("creates the single cart transform and stores all active bundles in its metafield", async () => {
    await bundles.save(SHOP, "test", { ...kit, status: "ACTIVE" });
    await bundles.save(SHOP, "test", {
      ...kit,
      title: "Cafe Opening Pack",
      parentVariantId: "gid://shopify/ProductVariant/10130",
      components: [
        {
          variantId: "gid://shopify/ProductVariant/10100",
          label: "Burr Grinder Pro",
          quantity: 1,
        },
      ],
      status: "ACTIVE",
    });
    await bundles.save(SHOP, "test", {
      ...kit,
      title: "Draft pack",
      parentVariantId: "gid://shopify/ProductVariant/10110",
      status: "DRAFT",
    });
    await drain();

    const state = await simState();
    expect(state.cartTransforms).toHaveLength(1);
    const config = JSON.parse(
      state.metafields.find(
        (m: { ownerId: string }) => m.ownerId === state.cartTransforms[0].id,
      ).value,
    );
    expect(config.bundles.map((b: { title: string }) => b.title)).toEqual([
      "Espresso Starter Kit",
      "Cafe Opening Pack",
    ]);
    // Three saves queued three jobs; the first run covered all of them.
    const jobs = await db.syncJob.findMany({ where: { kind: "BUNDLE_SYNC" } });
    expect(
      jobs.filter((j) => j.lastError?.startsWith("superseded")),
    ).toHaveLength(2);
  });

  it("refuses a second bundle on the same parent variant", async () => {
    await bundles.save(SHOP, "test", { ...kit, status: "DRAFT" });
    await expect(
      bundles.save(SHOP, "test", { ...kit, title: "Copy", status: "DRAFT" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("marks bundles broken when Shopify deletes a component product, and drops them from the config", async () => {
    await bundles.save(SHOP, "test", { ...kit, status: "ACTIVE" });
    await drain();
    // The merchant deletes the tamper product (1008) in Shopify admin.
    await sim("/_sim/products/delete", { id: "gid://shopify/Product/1008" });
    await db.$transaction((tx) =>
      enqueue(tx, SHOP, "VARIANT_DELETED", "gid://shopify/Product/1008", "t1"),
    );
    await drain();

    const [stored] = await bundles.list(SHOP);
    expect(stored.status).toBe("BROKEN");
    const state = await simState();
    const config = JSON.parse(
      state.metafields.find(
        (m: { ownerId: string }) => m.ownerId === state.cartTransforms[0].id,
      ).value,
    );
    expect(config.bundles).toEqual([]);
  });
});

describe("outbox and worker reliability", () => {
  it("queues one job per change even if the same change is enqueued twice", async () => {
    await db.$transaction(async (tx) => {
      await enqueue(tx, SHOP, "RULE_SYNC", "r1", 1);
      await enqueue(tx, SHOP, "RULE_SYNC", "r1", 1);
    });
    expect(await db.syncJob.count()).toBe(1);
  });

  it("retries a 502 with backoff, then succeeds", async () => {
    await rules.save(SHOP, "test", { ...wholesale, status: "ACTIVE" });
    await sim("/_sim/faults", { rate: 1, mode: "502" });
    await worker.tick();
    const job = await db.syncJob.findFirstOrThrow();
    expect(job).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(job.lastError).toMatch(/502/);

    await sim("/_sim/faults", { rate: 0 });
    await drain();
    expect((await db.syncJob.findFirstOrThrow()).status).toBe("DONE");
    expect((await simState()).discounts).toHaveLength(1);
  });

  it("waits out a THROTTLED answer instead of failing", async () => {
    await rules.save(SHOP, "test", { ...wholesale, status: "ACTIVE" });
    await sim("/_sim/bucket", { available: 0, restoreRate: 0.001 });
    await worker.tick();
    const job = await db.syncJob.findFirstOrThrow();
    expect(job.status).toBe("PENDING");
    expect(job.lastError).toMatch(/rate limit/i);
    expect(job.attempts).toBe(0); // throttling does not use up attempts
    expect(job.runAfter.getTime()).toBeGreaterThan(Date.now());
    await sim("/_sim/bucket", { available: 1000, restoreRate: 50 });
    await db.shop.update({
      where: { domain: SHOP },
      data: { syncPausedUntil: null },
    });
    await drain();
    expect((await db.syncJob.findFirstOrThrow()).status).toBe("DONE");
  });

  it("sends a rejected change to the dead-letter state, and replay works after the fix", async () => {
    const rule = await rules.save(SHOP, "test", {
      ...wholesale,
      status: "ACTIVE",
    });
    await drain();
    // The discount points at an id Shopify does not know (deleted by hand, restored from backup...)
    await db.pricingRule.update({
      where: { id: rule.id },
      data: { shopifyDiscountId: "gid://shopify/DiscountAutomaticNode/1" },
    });
    await rules.save(
      SHOP,
      "test",
      { ...wholesale, title: "Renamed", status: "ACTIVE" },
      { id: rule.id, version: rule.version },
    );
    await drain();
    const dead = await db.syncJob.findFirstOrThrow({
      where: { status: "DEAD" },
    });
    expect(dead.attempts).toBe(1);
    expect(dead.lastError).toMatch(/does not exist/);

    await db.pricingRule.update({
      where: { id: rule.id },
      data: { shopifyDiscountId: null },
    });
    expect((await worker.retryDead(SHOP, dead.id)).count).toBe(1);
    await drain();
    expect(
      (await db.syncJob.findUniqueOrThrow({ where: { id: dead.id } })).status,
    ).toBe("DONE");
  });

  it("gives up after MAX_ATTEMPTS transient failures", async () => {
    await rules.save(SHOP, "test", { ...wholesale, status: "ACTIVE" });
    await sim("/_sim/faults", { rate: 1, mode: "502" });
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      await db.syncJob.updateMany({
        where: { status: "PENDING" },
        data: { runAfter: new Date() },
      });
      await worker.tick();
    }
    await sim("/_sim/faults", { rate: 0 });
    const job = await db.syncJob.findFirstOrThrow();
    expect(job).toMatchObject({ status: "DEAD", attempts: MAX_ATTEMPTS });
  });

  it("a throttled shop puts the rest of its batch back without spending attempts", async () => {
    for (let i = 0; i < 5; i++) {
      await rules.save(SHOP, "test", {
        ...wholesale,
        title: `Rule ${i}`,
        status: "ACTIVE",
      });
    }
    await sim("/_sim/bucket", { available: 0, restoreRate: 0.001 });
    expect(await worker.tick(10)).toBe(5);
    const jobs = await db.syncJob.findMany();
    expect(jobs.every((j) => j.status === "PENDING" && j.attempts === 0)).toBe(
      true,
    );
    expect((await simState()).requests).toBe(1); // only the first job reached Shopify
    // The shop is paused: even due jobs are not claimed again until the refill time
    await db.syncJob.updateMany({ data: { runAfter: new Date() } });
    expect(await worker.tick(10)).toBe(0);
    expect(
      (
        await db.shop.findUniqueOrThrow({ where: { domain: SHOP } })
      ).syncPausedUntil!.getTime(),
    ).toBeGreaterThan(Date.now());
    await db.shop.update({
      where: { domain: SHOP },
      data: { syncPausedUntil: null },
    });
    await sim("/_sim/bucket", { available: 1000, restoreRate: 50 });
    await drain();
    expect(await db.syncJob.count({ where: { status: "DONE" } })).toBe(5);
  });

  it("parallel workers never run the same job twice", async () => {
    for (let i = 0; i < 40; i++) {
      await db.$transaction((tx) =>
        enqueue(tx, SHOP, "RULE_SYNC", `missing-${i}`, 1),
      );
    }
    const claimed = (
      await Promise.all(Array.from({ length: 4 }, () => worker.claim(15)))
    ).flat();
    expect(claimed).toHaveLength(40);
    expect(new Set(claimed.map((j) => j.id)).size).toBe(40);
  });

  it("backoff grows exponentially with full jitter and a cap", () => {
    expect(backoffMs(1, () => 0.999)).toBeLessThan(2000);
    expect(backoffMs(5, () => 0.999)).toBeLessThan(32_000);
    expect(backoffMs(30, () => 0.999)).toBeLessThanOrEqual(600_000);
    expect(backoffMs(5, () => 0)).toBe(0);
  });
});
