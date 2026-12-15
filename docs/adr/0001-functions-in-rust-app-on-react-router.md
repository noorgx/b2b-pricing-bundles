# 0001. Pricing logic in Rust Shopify Functions, admin on the React Router template

Date: 2026-12-16. Status: accepted.

## Context
- B2B tier prices and bundles must apply in Shopify checkout, under Shopify's limits: 11M instructions, 256 KiB wasm, 128 kB input for carts up to 200 lines ([Functions API](https://shopify.dev/docs/api/functions)).
- The merchant edits rules in the Shopify admin.

## Options
| Option | For | Against |
|---|---|---|
| Rust Functions (`shopify_function` 2.3) | smallest wasm, lowest instruction count, types generated from the schema at compile time | slower to iterate than JS |
| JavaScript Functions (Javy) | same language as the admin | larger modules, JS engine overhead per run |
| Draft orders / Scripts | none | Scripts are retired; draft orders bypass the normal checkout |

Admin: Shopify's official `shopify-app-template-react-router` (the Remix template is no longer offered by `shopify app init`), Polaris web components, Prisma on Postgres instead of the template's SQLite (SQLite only fits single-instance apps, per the template README).

## Decision
- Two Rust Functions: `tier-discount` (Discount API, `cart.lines.discounts.generate.run`) and `bundle-transform` (`cart.transform.run`).
- Domain rules exist twice by design (Rust in checkout, TypeScript for admin validation and preview). The JSON Schema contracts in `contracts/` and shared fixtures keep them in step.

## Consequences
- Measured: tier discount 3.06M instructions on a 200-line cart (28% of the limit), bundle transform 6.9M with 100 bundles (63%). See `artifacts/function-runs` from `npm run test:functions`.
- function-runner caught the bundle transform at 12.6M (over the limit) before the fix; it runs in CI.
