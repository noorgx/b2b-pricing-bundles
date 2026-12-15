# 0004. Admin API simulator that executes against Shopify's published schema

Date: 2026-12-16. Status: accepted.

## Context
- No Partner account or dev store is linked yet (README todo). Tests still need to exercise auth, billing, discounts, cart transforms, metafields, throttling and webhooks.
- A hand-written mock drifts from the real API silently.

## Decision
- `scripts/fetch-admin-schema.mjs` stores the public Admin GraphQL schema for 2026-10 (`contracts/shopify/admin-2026-10.graphql`, from shopify.dev's schema proxy).
- `sim/server.mjs` builds that schema with graphql-js and resolves only the fields the app uses. A query with a wrong field, argument or type fails the same way it would at Shopify.
- The simulator also plays the admin frame: OAuth token exchange, HS256 session tokens signed with the app secret, billing approval, HMAC-signed webhooks, the leaky-bucket cost limit and fault injection.
- In compose it answers as `https://demo-b2b.myshopify.com` (network alias, self-signed certificate trusted through `NODE_EXTRA_CA_CERTS`), so the app's Shopify client runs unmodified.
- `tests/contract` validates every document in `app/server/admin/documents.ts` against the schema.

## Consequences
- Behaviour beyond types (exact userError codes, rate-limit numbers) is modelled on the docs, not proven. The dev store run (todo) closes that gap.
