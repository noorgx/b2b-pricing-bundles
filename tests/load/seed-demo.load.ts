// Demo data for screenshots: run with SEED_DEMO=1 against the compose stack.
//   SEED_DEMO=1 npx vitest run --config vitest.load.config.ts tests/load/seed-demo.load.ts
import { PrismaClient } from "@prisma/client";
import { it } from "vitest";
import { bundlesService } from "../../app/server/bundles.server";
import { rulesService } from "../../app/server/rules.server";

const SHOP = "demo-b2b.myshopify.com";
const db = new PrismaClient();
const v = (n: number) => `gid://shopify/ProductVariant/${n}`;

it.skipIf(!process.env.SEED_DEMO)("seeds demo rules and bundles", async () => {
  const rules = rulesService(db);
  const bundles = bundlesService(db);
  await db.shop.upsert({
    where: { domain: SHOP },
    create: { domain: SHOP, plan: "GROWTH" },
    update: { plan: "GROWTH" },
  });

  await rules.save(SHOP, "maria@demo-b2b.test", {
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
      { minQuantity: 50, percentOff: 10 },
      { minQuantity: 100, percentOff: 15 },
    ],
    status: "ACTIVE",
  });
  await rules.save(SHOP, "maria@demo-b2b.test", {
    title: "Cups by the box",
    eligibility: "EVERYONE",
    customerTags: [],
    targets: [
      {
        kind: "PRODUCT",
        gid: "gid://shopify/Product/1006",
        label: "Paper Cups 8 oz",
      },
      {
        kind: "PRODUCT",
        gid: "gid://shopify/Product/1007",
        label: "Paper Cups 12 oz",
      },
    ],
    tiers: [
      { minQuantity: 5, percentOff: 4 },
      { minQuantity: 20, percentOff: 9 },
    ],
    status: "ACTIVE",
  });
  await rules.save(SHOP, "sam@demo-b2b.test", {
    title: "Partner roasters",
    eligibility: "TAGGED_CUSTOMERS",
    customerTags: ["partner", "roaster"],
    targets: [
      {
        kind: "COLLECTION",
        gid: "gid://shopify/Collection/503",
        label: "Barista Tools",
      },
    ],
    tiers: [{ minQuantity: 3, percentOff: 12 }],
    status: "PAUSED",
  });
  await rules.save(SHOP, "sam@demo-b2b.test", {
    title: "Restaurant group pilot",
    eligibility: "B2B_ONLY",
    customerTags: [],
    targets: [
      {
        kind: "COLLECTION",
        gid: "gid://shopify/Collection/502",
        label: "Cafe Supplies",
      },
    ],
    tiers: [
      { minQuantity: 24, percentOff: 6 },
      { minQuantity: 96, percentOff: 11 },
    ],
    status: "DRAFT",
  });

  await bundles.save(SHOP, "maria@demo-b2b.test", {
    title: "Espresso Starter Kit",
    parentVariantId: v(10120),
    percentOff: 10,
    components: [
      {
        variantId: v(10010),
        label: "House Espresso Blend - 250 g",
        quantity: 2,
      },
      { variantId: v(10080), label: "Steel Tamper 58 mm", quantity: 1 },
      { variantId: v(10090), label: "Milk Pitcher 600 ml", quantity: 1 },
    ],
    status: "ACTIVE",
  });
  await bundles.save(SHOP, "maria@demo-b2b.test", {
    title: "Cafe Opening Pack",
    parentVariantId: v(10130),
    percentOff: 8,
    components: [
      { variantId: v(10100), label: "Burr Grinder Pro", quantity: 1 },
      {
        variantId: v(10011),
        label: "House Espresso Blend - 1 kg",
        quantity: 5,
      },
      {
        variantId: v(10051),
        label: "Paper Cups 8 oz - Box of 1000",
        quantity: 2,
      },
      {
        variantId: v(10110),
        label: "Cleaning Tablets - Tub of 100",
        quantity: 1,
      },
    ],
    status: "ACTIVE",
  });
  await db.$disconnect();
});
