# 0002. Function schemas without a Partner login

Date: 2026-12-16. Status: accepted.

## Context
- `shopify app function schema` downloads the Function API schema for an app linked to a Partner account. No account is linked yet (todo in the README).
- Shopify's public templates (Shopify/function-examples) ship Rust schemas for older versions: Discount 2025-04, Cart Transform 2025-01.
- The 2026-10 Cart Transform reference renames the output: `expand/merge/update` became `lineExpand/linesMerge/lineUpdate`, `FunctionRunResult` became `CartTransformRunResult`, target `purchase.cart-transform.run` became `cart.transform.run` ([docs](https://shopify.dev/docs/api/functions/latest/cart-transform)).

## Options
1. Wait for an account, then generate. Blocks all Function work.
2. Write a schema by hand from the docs. Error prone, nothing to diff against.
3. Start from Shopify's published schema and apply only the documented 2026-10 renames. Small, reviewable diff.

## Decision
Option 3.
- `extensions/tier-discount/schema.graphql`: the 2025-04 discount schema unchanged. It already has the unified Discount API (`cart.lines.discounts.generate.run`, `productDiscountsAdd`, `discountClasses`).
- `extensions/bundle-transform/schema.graphql`: the 2025-01 schema with the renames above, nothing else.
- Input queries are checked against these schemas by function-runner (`-s`, `-q`) and by `tests/contract/function-queries.test.ts`.

## Consequences
- After `shopify app config link`, run `shopify app function schema` in both extensions and commit the diff. Any field drift then shows up in the Rust build (typegen fails at compile time).
- Fields added after 2025-04 are not used.
