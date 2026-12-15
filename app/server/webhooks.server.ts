// Webhook handling after the HMAC check (done by authenticate.webhook in the route).
// Shopify delivers at least once, so each event id is recorded first and repeats are dropped.
import type { PrismaClient } from "@prisma/client";
import { log } from "./observability/log.server";
import { metrics } from "./observability/metrics.server";
import { PLANS } from "./plans";
import { enqueue } from "./sync/outbox.server";

export interface WebhookInput {
  topic: string;
  shop: string;
  eventId: string;
  payload: unknown;
}

export type WebhookResult = "processed" | "duplicate" | "ignored";

const TOPICS: Record<string, string> = {
  PRODUCTS_DELETE: "products/delete",
  APP_UNINSTALLED: "app/uninstalled",
  APP_SUBSCRIPTIONS_UPDATE: "app_subscriptions/update",
  APP_SCOPES_UPDATE: "app/scopes_update",
  CUSTOMERS_DATA_REQUEST: "customers/data_request",
  CUSTOMERS_REDACT: "customers/redact",
  SHOP_REDACT: "shop/redact",
};

/** The library reports topics as PRODUCTS_DELETE; the header says products/delete. */
export function normalizeTopic(topic: string): string {
  return topic.includes("/")
    ? topic.toLowerCase()
    : (TOPICS[topic.toUpperCase()] ?? topic.toLowerCase());
}

export async function handleWebhook(
  db: PrismaClient,
  input: WebhookInput,
): Promise<WebhookResult> {
  const topic = normalizeTopic(input.topic);
  const result = await db.$transaction(async (tx) => {
    // Inbox: the insert and the effect commit together, so a crash between them cannot lose or double an event.
    const inserted = await tx.webhookEvent.createMany({
      data: [{ eventId: input.eventId, shopDomain: input.shop, topic }],
      skipDuplicates: true,
    });
    if (inserted.count === 0) return "duplicate" as const;

    switch (topic) {
      case "products/delete": {
        const id = (input.payload as { id?: number | string })?.id;
        if (!id) return "ignored" as const;
        const shop = await tx.shop.findUnique({
          where: { domain: input.shop },
        });
        if (!shop) return "ignored" as const;
        await enqueue(
          tx,
          input.shop,
          "VARIANT_DELETED",
          `gid://shopify/Product/${id}`,
          input.eventId,
        );
        return "processed" as const;
      }
      case "app/uninstalled": {
        await tx.session.deleteMany({ where: { shop: input.shop } });
        await tx.shop.updateMany({
          where: { domain: input.shop },
          data: {
            uninstalledAt: new Date(),
            plan: "NONE",
            cartTransformId: null,
          },
        });
        // Shopify removes the app's discounts and cart transform itself; pending jobs can only fail now.
        await tx.syncJob.updateMany({
          where: {
            shopDomain: input.shop,
            status: { in: ["PENDING", "RUNNING"] },
          },
          data: {
            status: "DONE",
            lastError: "app uninstalled",
            finishedAt: new Date(),
          },
        });
        return "processed" as const;
      }
      case "app_subscriptions/update": {
        const sub = (
          input.payload as {
            app_subscription?: { name?: string; status?: string };
          }
        )?.app_subscription;
        if (!sub) return "ignored" as const;
        const plan =
          sub.status === "ACTIVE"
            ? sub.name === PLANS.GROWTH.name
              ? "GROWTH"
              : sub.name === PLANS.STARTER.name
                ? "STARTER"
                : "NONE"
            : "NONE";
        await tx.shop.upsert({
          where: { domain: input.shop },
          create: { domain: input.shop, plan },
          update: { plan },
        });
        return "processed" as const;
      }
      default:
        // customers/data_request, customers/redact, shop/redact: no customer data is stored.
        return "ignored" as const;
    }
  });
  metrics.webhooks.inc({ topic, result });
  log.info("webhook", {
    topic,
    shop: input.shop,
    eventId: input.eventId,
    result,
  });
  return result;
}
