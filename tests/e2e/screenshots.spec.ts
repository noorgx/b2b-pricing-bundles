// Screenshot set for the README. Run: SCREENSHOTS=1 npx playwright test tests/e2e/screenshots.spec.ts
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { openAdmin, resetShop, SIM } from "./admin";

const OUT = "docs/screenshots";
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1");
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 1000 } });

const shot = (page: import("@playwright/test").Page, name: string) =>
  page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });

async function settle(page: import("@playwright/test").Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600); // Polaris web components finish upgrading
}

test("plan selection on a fresh install", async ({ page }) => {
  await resetShop();
  await openAdmin(page, "/app");
  await expect(page).toHaveURL(/\/app\/plan/);
  await settle(page);
  await shot(page, "01-plan");
  await page.getByRole("button", { name: "Start Growth trial" }).click();
  await expect(
    page.getByRole("heading", { name: "B2B pricing and bundles" }),
  ).toBeVisible({ timeout: 20_000 });
});

test("seeded admin pages", async ({ page }) => {
  execFileSync(
    "npx",
    [
      "vitest",
      "run",
      "--config",
      "vitest.load.config.ts",
      "tests/load/seed-demo.load.ts",
    ],
    {
      env: { ...process.env, SEED_DEMO: "1" },
      stdio: "pipe",
      shell: process.platform === "win32",
    },
  );
  // Let the worker push everything to Shopify (2 active + 1 paused rule; the draft stays local)
  await expect
    .poll(
      async () =>
        (await (await fetch(`${SIM}/_sim/state`)).json()).discounts.length,
      { timeout: 30_000 },
    )
    .toBe(3);
  await page.waitForTimeout(1500);

  await openAdmin(page, "/app");
  await settle(page);
  await shot(page, "02-overview");

  await openAdmin(page, "/app/rules");
  await settle(page);
  await shot(page, "03-rules");

  await page.getByRole("link", { name: "Wholesale cafes" }).click();
  await page.waitForURL(/\/app\/rules\/[0-9a-f-]{36}/);
  await settle(page);
  await page.getByLabel("Units in the cart").fill("60");
  await page.waitForTimeout(300);
  await shot(page, "04-rule-editor");

  await openAdmin(page, "/app/rules/new");
  await settle(page);
  await page
    .getByLabel("Who gets these prices")
    .selectOption("TAGGED_CUSTOMERS");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Validation failed").first()).toBeVisible();
  await settle(page);
  await shot(page, "05-rule-validation");

  await openAdmin(page, "/app/bundles");
  await settle(page);
  await shot(page, "06-bundles");

  await page.getByRole("link", { name: "Cafe Opening Pack" }).click();
  await page.waitForURL(/\/app\/bundles\/[0-9a-f-]{36}/);
  await settle(page);
  await shot(page, "07-bundle-editor");
});

test("failure handling: deleted product and a rejected change", async ({
  page,
}) => {
  // The merchant deletes the tamper in Shopify: the starter kit breaks and leaves checkout
  await fetch(`${SIM}/_sim/products/delete`, {
    method: "POST",
    body: JSON.stringify({ id: "gid://shopify/Product/1008" }),
  });
  // A discount removed by hand in Shopify admin: the next update is rejected and dead-lettered
  execFileSync(
    "docker",
    ["compose", "exec", "-T", "db", "psql", "-U", "app", "-d", "pricing"],
    {
      input: `UPDATE "PricingRule" SET "shopifyDiscountId" = 'gid://shopify/DiscountAutomaticNode/1' WHERE title = 'Cups by the box';`,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  await openAdmin(page, "/app/rules");
  await page.getByRole("link", { name: "Cups by the box" }).click();
  await page.waitForURL(/\/app\/rules\/[0-9a-f-]{36}/);
  await page
    .getByLabel("Title", { exact: true })
    .fill("Cups by the box (2027)");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("The change is queued").first()).toBeVisible();
  await page.waitForTimeout(4000);

  await openAdmin(page, "/app");
  await expect(page.getByText("1 bundle stopped working").first()).toBeVisible({
    timeout: 15_000,
  });
  await settle(page);
  await shot(page, "08-overview-alerts");

  await openAdmin(page, "/app/sync");
  await settle(page);
  await shot(page, "09-sync-status");
});
