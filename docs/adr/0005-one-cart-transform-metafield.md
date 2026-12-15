# 0005. All bundles in one cart transform metafield

Date: 2026-12-16. Status: accepted.

## Context
- Shopify allows one cart transform per app per store ([docs](https://shopify.dev/docs/api/functions/latest/cart-transform)).
- The function must know every bundle: which parent variant expands into what, and which tagged components merge.

## Options
1. A metafield per parent variant, read in the input query. Expand works; merge cannot, because the function sees only variants that are in the cart, not the bundle definitions.
2. One JSON metafield on the cart transform holding all active bundles.

## Decision
Option 2. `$app:function-configuration` on the cart transform, written with `metafieldsSet` and `compareDigest` (compare and set), so two workers cannot overwrite each other with stale data.

## Consequences
- Size is bounded: 100 active bundles x 10 components keeps the input under the 128 kB limit (measured 85 KB input, 6.9M instructions with 100 bundles on a 200-line cart).
- Every bundle change rewrites the whole document; the worker coalesces queued bundle syncs so a burst of edits costs one write.
