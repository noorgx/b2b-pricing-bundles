import { PrismaClient } from "@prisma/client";
import { createAdminGateway } from "../../app/server/admin/gateway";

export const SIM = "http://127.0.0.1:4402";
export const SHOP = "demo-b2b.myshopify.com";
export const db = new PrismaClient();

export const simGraphql = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) =>
  fetch(`${SIM}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shopify-access-token": "shpat_sim_local_only",
    },
    body: JSON.stringify({ query, variables: options?.variables }),
  });

export const gateway = createAdminGateway(simGraphql);

export async function simState() {
  return (await fetch(`${SIM}/_sim/state`)).json();
}

export async function sim(path: string, body: unknown = {}) {
  return (
    await fetch(`${SIM}${path}`, { method: "POST", body: JSON.stringify(body) })
  ).json();
}

export async function resetAll(plan: "NONE" | "STARTER" | "GROWTH" = "GROWTH") {
  await db.$executeRawUnsafe(
    `TRUNCATE "Session", "AuditLog", "SyncJob", "WebhookEvent", "BundleComponent", "Bundle", "RuleCustomerTag", "RuleTarget", "PriceTier", "PricingRule", "Shop" CASCADE`,
  );
  await db.shop.create({ data: { domain: SHOP, plan } });
  await sim("/_sim/reset");
}
