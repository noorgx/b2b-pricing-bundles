// Plays the Shopify admin around the embedded app, the parts App Bridge does:
// a fresh session token on every same-origin fetch, and following the
// reauthorize header (billing approval, re-auth) with a top-level redirect.
import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

export const SIM = process.env.SIM_URL ?? "http://localhost:4400";

export async function openAdmin(page: Page, path = "/app") {
  await page.route(
    "https://cdn.shopify.com/shopifycloud/app-bridge.js",
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "/* App Bridge is emulated by tests/e2e/admin.ts */",
      }),
  );
  await page.addInitScript((sim) => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
        location.href,
      );
      if (url.origin !== location.origin) return original(input, init);
      const token = await (await original(`${sim}/_sim/session-token`)).text();
      const headers = new Headers(
        init.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      headers.set("Authorization", `Bearer ${token}`);
      const response = await original(input, { ...init, headers });
      const reauth = response.headers.get(
        "X-Shopify-API-Request-Failure-Reauthorize-Url",
      );
      if (reauth) location.assign(reauth);
      return response;
    };
  }, SIM);
  // In the admin, App Bridge moves s-app-nav into the sidebar; outside it, hide the fallback links.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "s-app-nav { display: none !important; }";
      document.head.appendChild(style);
    });
  });
  await page.goto(`${SIM}/_sim/admin/open?path=${encodeURIComponent(path)}`);
}

/** Fresh install: empty app database (sessions included) and a reset simulated shop. */
export async function resetShop() {
  const sql =
    'TRUNCATE "Session", "AuditLog", "SyncJob", "WebhookEvent", "BundleComponent", "Bundle", ' +
    '"RuleCustomerTag", "RuleTarget", "PriceTier", "PricingRule", "Shop" CASCADE';
  // No shell: the SQL goes in on stdin, so quoting works the same on Windows and Linux.
  execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "db",
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "app",
      "-d",
      "pricing",
    ],
    {
      input: `${sql};`,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  await fetch(`${SIM}/_sim/reset`, { method: "POST" });
}

export async function simState() {
  return (await fetch(`${SIM}/_sim/state`)).json();
}

/** Polaris fields are custom elements; type into their inner input. */
export async function fill(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true }).first();
  await field.click();
  await field.fill(value);
}

export async function waitForSync(
  predicate: (s: Awaited<ReturnType<typeof simState>>) => boolean,
  ms = 15_000,
) {
  await expect
    .poll(async () => predicate(await simState()), { timeout: ms })
    .toBe(true);
}
