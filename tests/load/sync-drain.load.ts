// Burst of rule changes drained by the real worker container against the simulator's
// cost bucket (1000 points, 50/s refill: Shopify's standard Admin API limit).
// Prints changes/s, end-to-end latency per change, throttle hits, retries and losses.
import { writeFileSync, mkdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { it } from "vitest";
import { rulesService } from "../../app/server/rules.server";

const SIM = "http://127.0.0.1:4400";
const SHOP = "demo-b2b.myshopify.com";
const RULES = Number(process.env.RULES ?? 50);
const EDITS = Number(process.env.EDITS ?? 4);
const db = new PrismaClient();
const rules = rulesService(db);

async function run(label: string, faultRate: number) {
  await db.$executeRawUnsafe(
    `TRUNCATE "AuditLog", "SyncJob", "WebhookEvent", "BundleComponent", "Bundle", "RuleCustomerTag", "RuleTarget", "PriceTier", "PricingRule" CASCADE`,
  );
  await db.shop.upsert({
    where: { domain: SHOP },
    create: { domain: SHOP, plan: "GROWTH" },
    update: { plan: "GROWTH", syncPausedUntil: null },
  });
  await fetch(`${SIM}/_sim/reset`, { method: "POST" });
  await fetch(`${SIM}/_sim/faults`, {
    method: "POST",
    body: JSON.stringify({ rate: faultRate, mode: "502" }),
  });

  const started = Date.now();
  const saved = await Promise.all(
    Array.from({ length: RULES }, (_, i) =>
      rules.save(SHOP, "load", {
        title: `Tier ${i}`,
        eligibility: "B2B_ONLY",
        customerTags: [],
        targets: [
          {
            kind: "COLLECTION",
            gid: "gid://shopify/Collection/501",
            label: "Coffee",
          },
        ],
        tiers: [{ minQuantity: 10, percentOff: 5 }],
        status: "ACTIVE",
      }),
    ),
  );
  // Each rule is then edited several times in a row, as a merchant tuning prices would.
  for (let e = 1; e <= EDITS; e++) {
    await Promise.all(
      saved.map(async (r, i) => {
        const current = await db.pricingRule.findUniqueOrThrow({
          where: { id: r.id },
        });
        await rules.save(
          SHOP,
          "load",
          {
            title: `Tier ${i}`,
            eligibility: "B2B_ONLY",
            customerTags: [],
            targets: [
              {
                kind: "COLLECTION",
                gid: "gid://shopify/Collection/501",
                label: "Coffee",
              },
            ],
            tiers: [{ minQuantity: 10, percentOff: 5 + e }],
            status: "ACTIVE",
          },
          { id: r.id, version: current.version },
        );
      }),
    );
  }
  const changes = RULES * (EDITS + 1);

  // Wait until the outbox is empty
  for (;;) {
    const open = await db.syncJob.count({
      where: { status: { in: ["PENDING", "RUNNING"] } },
    });
    if (open === 0) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const elapsed = (Date.now() - started) / 1000;
  await fetch(`${SIM}/_sim/faults`, {
    method: "POST",
    body: JSON.stringify({ rate: 0 }),
  });

  const jobs = await db.syncJob.findMany();
  const latencies = jobs
    .filter((j) => j.finishedAt)
    .map((j) => j.finishedAt!.getTime() - j.createdAt.getTime())
    .sort((a, b) => a - b);
  const q = (p: number) =>
    latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];
  const state = await (await fetch(`${SIM}/_sim/state`)).json();

  // Every rule's Shopify discount must hold the last edit
  const lastPct = 5 + EDITS;
  const stale = state.metafields.filter(
    (m: { key: string; value: string; ownerId: string }) =>
      m.key === "function-configuration" &&
      m.ownerId.includes("Discount") &&
      JSON.parse(m.value).tiers[0].percentOff !== lastPct,
  ).length;

  const result = {
    label,
    faultRate,
    changes,
    jobs: jobs.length,
    done: jobs.filter((j) => j.status === "DONE").length,
    dead: jobs.filter((j) => j.status === "DEAD").length,
    retriedJobs: jobs.filter((j) => j.attempts > 1).length,
    discounts: state.discounts.length,
    staleDiscounts: stale,
    adminRequests: state.requests,
    throttled: state.throttled,
    seconds: elapsed,
    changesPerSecond: Number((changes / elapsed).toFixed(1)),
    latencyMs: { p50: q(0.5), p95: q(0.95), p99: q(0.99) },
  };
  console.log(JSON.stringify(result));
  return result;
}

it("drains a burst of rule changes with and without Shopify failures", async () => {
  const results = [await run("clean", 0), await run("10% 502s", 0.1)];
  mkdirSync("artifacts", { recursive: true });
  writeFileSync("artifacts/sync-drain.json", JSON.stringify(results, null, 2));
  await db.$disconnect();
});
