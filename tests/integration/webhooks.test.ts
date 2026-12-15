import { beforeEach, describe, expect, it } from "vitest";
import {
  handleWebhook,
  normalizeTopic,
} from "../../app/server/webhooks.server";
import { db, resetAll, SHOP } from "./helpers";

beforeEach(() => resetAll("STARTER"));

describe("webhooks", () => {
  it("normalizes library and header topic formats", () => {
    expect(normalizeTopic("APP_SUBSCRIPTIONS_UPDATE")).toBe(
      "app_subscriptions/update",
    );
    expect(normalizeTopic("PRODUCTS_DELETE")).toBe("products/delete");
    expect(normalizeTopic("products/delete")).toBe("products/delete");
  });

  it("applies a delivery once even when Shopify retries it", async () => {
    const delivery = {
      topic: "PRODUCTS_DELETE",
      shop: SHOP,
      eventId: "evt-1",
      payload: { id: 1008 },
    };
    const results = await Promise.all([
      handleWebhook(db, delivery),
      handleWebhook(db, delivery),
      handleWebhook(db, delivery),
    ]);
    expect(results.sort()).toEqual(["duplicate", "duplicate", "processed"]);
    const jobs = await db.syncJob.findMany();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      kind: "VARIANT_DELETED",
      aggregateId: "gid://shopify/Product/1008",
    });
  });

  it("uninstall clears sessions, plan and pending jobs", async () => {
    await db.session.create({
      data: { id: "offline_x", shop: SHOP, state: "s", accessToken: "t" },
    });
    await db.syncJob.create({
      data: {
        shopDomain: SHOP,
        kind: "BUNDLE_SYNC",
        aggregateId: SHOP,
        dedupeKey: "k1",
      },
    });
    await handleWebhook(db, {
      topic: "APP_UNINSTALLED",
      shop: SHOP,
      eventId: "evt-2",
      payload: {},
    });
    expect(await db.session.count()).toBe(0);
    expect(
      (await db.shop.findUniqueOrThrow({ where: { domain: SHOP } })).plan,
    ).toBe("NONE");
    expect((await db.syncJob.findFirstOrThrow()).status).toBe("DONE");
  });

  it("subscription updates set the plan", async () => {
    await handleWebhook(db, {
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      shop: SHOP,
      eventId: "evt-3",
      payload: { app_subscription: { name: "Growth", status: "ACTIVE" } },
    });
    expect(
      (await db.shop.findUniqueOrThrow({ where: { domain: SHOP } })).plan,
    ).toBe("GROWTH");
    await handleWebhook(db, {
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      shop: SHOP,
      eventId: "evt-4",
      payload: { app_subscription: { name: "Growth", status: "CANCELLED" } },
    });
    expect(
      (await db.shop.findUniqueOrThrow({ where: { domain: SHOP } })).plan,
    ).toBe("NONE");
  });

  it("compliance topics are acknowledged without storing anything", async () => {
    expect(
      await handleWebhook(db, {
        topic: "CUSTOMERS_REDACT",
        shop: SHOP,
        eventId: "evt-5",
        payload: {},
      }),
    ).toBe("ignored");
  });
});
