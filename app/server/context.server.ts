// Per-request context for admin routes: verified shop, staff actor, Admin API gateway.
import { redirect } from "react-router";
import prisma from "../db.server";
import {
  authenticate,
  BILLING_IS_TEST,
  GROWTH_PLAN,
  STARTER_PLAN,
} from "../shopify.server";
import { createAdminGateway } from "./admin/gateway";

export async function adminContext(request: Request) {
  const { session, admin, billing } = await authenticate.admin(request);
  const user = session.onlineAccessInfo?.associated_user;
  return {
    shop: session.shop,
    actor: user?.email ?? user?.id?.toString() ?? "staff",
    billing,
    gateway: createAdminGateway(admin.graphql as never),
  };
}

/** Reads the active subscription from Shopify, caches the plan, and sends shops without one to /app/plan. */
export async function requirePlan(request: Request) {
  const ctx = await adminContext(request);
  const { appSubscriptions } = await ctx.billing.check({
    plans: [STARTER_PLAN, GROWTH_PLAN],
    isTest: BILLING_IS_TEST,
  });
  const active = appSubscriptions[0];
  const plan: "NONE" | "STARTER" | "GROWTH" =
    active?.name === GROWTH_PLAN
      ? "GROWTH"
      : active?.name === STARTER_PLAN
        ? "STARTER"
        : "NONE";
  await prisma.shop.upsert({
    where: { domain: ctx.shop },
    create: { domain: ctx.shop, plan },
    update: { plan, uninstalledAt: null },
  });
  const url = new URL(request.url);
  if (plan === "NONE" && url.pathname !== "/app/plan") {
    throw redirect(`/app/plan${url.search}`);
  }
  return { ...ctx, plan };
}

/** Form values come as strings; this keeps parsing in one place. */
export function formJson<T>(form: FormData, key = "payload"): T {
  const raw = form.get(key);
  if (typeof raw !== "string")
    throw new Response("Missing form payload", { status: 400 });
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Response("Malformed form payload", { status: 400 });
  }
}
