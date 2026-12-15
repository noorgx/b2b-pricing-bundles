// Merchant journeys through the real app in the compose stack. Shopify is the simulator:
// token exchange, billing approval, Admin API on the real schema, signed webhooks.
import { expect, test } from "@playwright/test";
import { openAdmin, resetShop, SIM, simState, waitForSync } from "./admin";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await resetShop();
});

test("a new shop picks a plan through Shopify billing", async ({ page }) => {
  await openAdmin(page, "/app");
  await expect(page).toHaveURL(/\/app\/plan/);
  await expect(page.getByText("Choose a plan to start").first()).toBeVisible();
  await page.getByRole("button", { name: "Start Growth trial" }).click();
  // Shopify's approval page sends the merchant back into the app
  await expect(
    page.getByRole("heading", { name: "B2B pricing and bundles" }),
  ).toBeVisible({ timeout: 20_000 });
  const state = await simState();
  expect(
    state.subscriptions.filter(
      (s: { status: string }) => s.status === "ACTIVE",
    ),
  ).toHaveLength(1);
});

test("a pricing rule becomes a Shopify discount with the function configuration", async ({
  page,
}) => {
  await openAdmin(page, "/app/rules/new");
  await page.getByLabel("Title", { exact: true }).fill("Wholesale cafes");
  await page.getByLabel("Add collections").fill("Coffee");
  await page.getByRole("button", { name: "Add Coffee" }).click();
  await page.getByLabel("Status", { exact: true }).selectOption("ACTIVE");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("The change is queued").first()).toBeVisible();

  await waitForSync(
    (s) => s.discounts.length === 1 && s.discounts[0].status === "ACTIVE",
  );
  const state = await simState();
  const config = JSON.parse(
    state.metafields.find(
      (m: { ownerId: string }) => m.ownerId === state.discounts[0].discountId,
    ).value,
  );
  expect(config).toMatchObject({
    title: "Wholesale cafes",
    eligibility: "B2B_ONLY",
    collectionIds: ["gid://shopify/Collection/501"],
    tiers: [
      { minQuantity: 10, percentOff: 5 },
      { minQuantity: 50, percentOff: 10 },
    ],
  });
  // Storefront and checkout read the same rules
  expect(
    state.metafields.some(
      (m: { key: string; ownerId: string }) =>
        m.key === "tiers" && m.ownerId === "gid://shopify/Shop/1",
    ),
  ).toBe(true);
});

test("validation errors show on the field, nothing is saved", async ({
  page,
}) => {
  await openAdmin(page, "/app/rules/new");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Validation failed").first()).toBeVisible();
  await expect(page.getByText("Title is required").first()).toBeVisible();
});

test("two staff editing the same rule: the second save gets a conflict, not a silent overwrite", async ({
  browser,
}) => {
  const a = await browser.newPage();
  const b = await browser.newPage();
  await openAdmin(a, "/app/rules");
  await a.getByRole("link", { name: "Wholesale cafes" }).click();
  await a.waitForURL(/\/app\/rules\/[0-9a-f-]{36}/);
  const url = new URL(a.url());
  await openAdmin(b, url.pathname);
  await expect(b.getByLabel("Title", { exact: true })).toHaveValue(
    "Wholesale cafes",
  );

  await a.getByLabel("Title", { exact: true }).fill("Wholesale cafes EU");
  await a.getByRole("button", { name: "Save" }).first().click();
  await expect(a.getByText("The change is queued").first()).toBeVisible();

  await b.getByLabel("Title", { exact: true }).fill("Wholesale cafes US");
  await b.getByRole("button", { name: "Save" }).first().click();
  await expect(b.getByText("Edit conflict").first()).toBeVisible();
});

test("a bundle reaches the cart transform and breaks safely when a product is deleted", async ({
  page,
}) => {
  await openAdmin(page, "/app/bundles/new");
  await page
    .getByLabel("The product variant buyers add to the cart")
    .fill("Starter");
  await page.getByRole("button", { name: /^Add Espresso Starter Kit/ }).click();
  await page.getByLabel("Bundle discount", { exact: true }).fill("10");
  await page.getByLabel("Add a component").fill("Tamper");
  await page.getByRole("button", { name: /^Add Steel Tamper/ }).click();
  await page.getByLabel("Add a component").fill("House Espresso");
  await page
    .getByRole("button", { name: /^Add House Espresso Blend - 250 g/ })
    .click();
  await page.getByLabel("Status", { exact: true }).selectOption("ACTIVE");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(
    page.getByText("Active bundles reach the cart transform").first(),
  ).toBeVisible();

  await waitForSync(
    (s) =>
      s.cartTransforms.length === 1 &&
      s.metafields.some(
        (m: { ownerId: string; value: string }) =>
          m.ownerId === s.cartTransforms[0].id &&
          m.value.includes("Espresso Starter Kit"),
      ),
  );

  // The merchant deletes the tamper in Shopify admin; Shopify sends products/delete
  const res = await fetch(`${SIM}/_sim/products/delete`, {
    method: "POST",
    body: JSON.stringify({ id: "gid://shopify/Product/1008" }),
  });
  expect((await res.json()).status).toBe(200);
  await waitForSync((s) => {
    const ct = s.cartTransforms[0];
    const mf = s.metafields.find(
      (m: { ownerId: string; key: string }) =>
        m.ownerId === ct.id && m.key === "function-configuration",
    );
    return JSON.parse(mf.value).bundles.length === 0;
  });
  await openAdmin(page, "/app");
  await expect(
    page.getByText("1 bundle stopped working").first(),
  ).toBeVisible();
});

test("sync status lists every change with its outcome", async ({ page }) => {
  await openAdmin(page, "/app/sync");
  await expect(
    page.getByRole("heading", { name: "Sync status" }),
  ).toBeVisible();
  await expect(page.getByText("Wholesale cafes EU").first()).toBeVisible();
  await expect(page.getByText("Deleted product check").first()).toBeVisible();
});
