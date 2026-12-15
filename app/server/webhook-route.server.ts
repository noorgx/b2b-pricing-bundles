import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { handleWebhook } from "./webhooks.server";

/** Shared action for every webhook route: HMAC check, then the inbox handler. */
export async function webhookAction({ request }: ActionFunctionArgs) {
  const eventId =
    request.headers.get("x-shopify-event-id") ??
    request.headers.get("x-shopify-webhook-id");
  const { shop, topic, payload, webhookId } =
    await authenticate.webhook(request);
  await handleWebhook(prisma, {
    topic,
    shop,
    eventId: eventId ?? webhookId,
    payload,
  });
  return new Response(null, { status: 200 });
}
