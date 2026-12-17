# B2B Pricing & Bundles: Shopify App with Rust Functions

Showcase project (not client work). An embedded Shopify app for wholesale sellers: quantity tier prices for B2B company buyers or tagged customers, and product bundles that expand or merge at checkout.

- **Checkout pricing:** two Rust Shopify Functions run inside Shopify checkout (tier discount, bundle transform).
- **Admin app:** keeps Shopify in sync through an outbox with retries.
- **Storefront:** theme app blocks and a checkout block.
- **Shopify simulator:** executes every request against Shopify's published 2026-10 Admin schema.

![Rule editor](docs/screenshots/04-rule-editor.png)

## Results

Measured locally. Shopify is replaced by a simulator that executes every request against Shopify's published 2026-10 Admin schema (see below); the functions run in Shopify's own `function-runner`.

| What | Number |
|---|---|
| Tier discount function, 200-line cart | **3.06M instructions** (28% of the 11M limit), 70 KB wasm (limit 256 KiB) |
| Bundle function, 200-line cart, 100 bundles | **6.9M instructions** (63%), 55 KB wasm, 85 KB input (limit 128 kB). Was 12.6M, over the limit, before the fix found by function-runner |
| Webhook ingest (k6) | 200 deliveries/s for 60 s, one in three a repeat: p95 **8.6 ms**, p99 10.9 ms, 0 errors; 12,001 deliveries, 8,001 unique, **8,001 jobs** |
| Outbox drain under Shopify's cost limit | 250 changes (50 rules, 5 edits each) in a burst: drained in **56.5 s**, 509 Admin API calls, 53 throttle waits, **0 dead, 0 stale discounts**. With 10% of Shopify calls failing with 502: 86 s, 30 jobs retried, 0 dead, 0 stale |
| Plan limit race | 6 parallel activations on a 3-rule plan: exactly 3 succeed |
| Tests | 25 Rust (pricing, bundle planning, fixtures through the real entrypoints), 83 Vitest (domain, contracts, gateway errors, 24 integration flows on Postgres + simulator), 6 Playwright journeys (18/18 over 3 repeat runs) |

## What testing found

Problems the load and limit tests found, all fixed and covered by tests:

1. **Bundle function over the instruction limit at 200 lines.** Copied strings, prefix-heavy id compares.
2. **Throttled syncs used up retry attempts** and backed off for minutes; some died from rate limiting alone.
3. **The Shopify client throws GraphQL errors instead of returning them,** so the worker missed THROTTLED; tests now use the library's error shapes.
4. **A throttled shop's jobs were claimed and throttled again and again** (2,187 times a minute); the shop now pauses.
5. **Every queued edit of a rule was pushed separately.** Queued syncs of one rule now coalesce (drain 227 s to 56.5 s, Admin API calls 1,747 to 509).

## How it works

Stack: React Router 7 (Shopify app template) · Polaris web components · Rust Shopify Functions (`shopify_function` 2.3, wasm) · Checkout UI extension (Preact) · Theme app extension · Admin GraphQL 2026-10 · Shopify billing · PostgreSQL 17 + Prisma · Vitest · Playwright · k6 · Terraform (AWS ECS) · Prometheus + Grafana

- **Checkout:** `tier-discount` (Discount API, `cart.lines.discounts.generate.run`) adds up the quantities of all targeted lines and applies the highest tier reached, only for B2B company buyers or tagged customers. `bundle-transform` (`cart.transform.run`) expands a bundle product into its components and merges component lines added from the bundle block into one discounted line.
- **Configuration:** each rule is an automatic app discount whose `$app:function-configuration` metafield holds the rule; all bundles live in one metafield on the shop's single cart transform, written with `compareDigest`. JSON Schemas in `contracts/` define both documents; the app and the Rust fixtures are tested against them.
- **Sync:** a change, its audit entry and its outbox job commit in one transaction (optimistic lock on `version`, plan limit under a shop row lock). A worker claims jobs with `FOR UPDATE SKIP LOCKED`, pushes the current state, retries 5xx and timeouts with 2^n s full jitter, waits out Shopify's cost limit without spending attempts, and stops after 8 tries or a Shopify rejection. Dead jobs are retried from the Sync status page.
- **Webhooks:** HMAC checked by the library, event id stored in an inbox table in the same transaction as the effect. `products/delete` marks affected bundles broken and removes them from checkout.
- **Storefront:** a theme app block shows the volume table (collection membership checked in Liquid), a bundle builder block adds components tagged for merging, and a checkout block shows how many units reach the next tier.
- **Alerts:** `deploy/observability/alerts.yml` (dead jobs, backlog, retry rate); dashboard in `deploy/observability/grafana`.

### Shopify simulator and contract

- `contracts/shopify/admin-2026-10.graphql` is Shopify's public Admin schema (`scripts/fetch-admin-schema.mjs`). The simulator builds it with graphql-js, so a wrong field or argument fails as it would at Shopify, and every document in `app/server/admin/documents.ts` is validated against it in CI.
- It also plays the admin frame: token exchange, HS256 session tokens, billing approval, signed webhooks, the 1000-point leaky bucket and fault injection. The app reaches it as `https://demo-b2b.myshopify.com` over TLS, with no test code in the app.
- Function schemas: Shopify serves the 2026-10 versions only after a Partner login, so the bundle schema is Shopify's published one with the documented 2026-10 renames ([ADR 0002](docs/adr/0002-function-schemas-without-partner-login.md)).

## Screenshots

<!-- gallery:screenshots:start -->
9 screenshots from local runs (showcase, not client data).

<table>
<tr><td width="50%" valign="top"><a href="docs/screenshots/01-plan.png"><img src="docs/screenshots/01-plan.png" alt="Plan choice through Shopify billing"></a><br><sub>Plan choice through Shopify billing</sub></td><td width="50%" valign="top"><a href="docs/screenshots/02-overview.png"><img src="docs/screenshots/02-overview.png" alt="Overview"></a><br><sub>Overview</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/03-rules.png"><img src="docs/screenshots/03-rules.png" alt="Pricing rules with Shopify sync state"></a><br><sub>Pricing rules with Shopify sync state</sub></td><td width="50%" valign="top"><a href="docs/screenshots/04-rule-editor.png"><img src="docs/screenshots/04-rule-editor.png" alt="Rule editor"></a><br><sub>Rule editor</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/05-rule-validation.png"><img src="docs/screenshots/05-rule-validation.png" alt="Validation on the field"></a><br><sub>Validation on the field</sub></td><td width="50%" valign="top"><a href="docs/screenshots/06-bundles.png"><img src="docs/screenshots/06-bundles.png" alt="Bundles"></a><br><sub>Bundles</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/07-bundle-editor.png"><img src="docs/screenshots/07-bundle-editor.png" alt="Bundle editor"></a><br><sub>Bundle editor</sub></td><td width="50%" valign="top"><a href="docs/screenshots/08-overview-alerts.png"><img src="docs/screenshots/08-overview-alerts.png" alt="A deleted product breaks a bundle safely"></a><br><sub>A deleted product breaks a bundle safely</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/09-sync-status.png"><img src="docs/screenshots/09-sync-status.png" alt="Sync status: retries and dead letter"></a><br><sub>Sync status: retries and dead letter</sub></td></tr>
</table>
<!-- gallery:screenshots:end -->

## Architecture

<!-- gallery:architecture:start -->
Nine draw.io diagrams; source in `docs/diagrams/architecture.drawio`. Click for full size.

<table>
<tr><td width="33%" valign="top"><a href="docs/diagrams/1-context.png"><img src="docs/diagrams/1-context.png" alt="1. System context"></a><br><sub>1. System context</sub></td><td width="33%" valign="top"><a href="docs/diagrams/2-containers.png"><img src="docs/diagrams/2-containers.png" alt="2. Containers"></a><br><sub>2. Containers</sub></td><td width="33%" valign="top"><a href="docs/diagrams/3-deployment.png"><img src="docs/diagrams/3-deployment.png" alt="3. Deployment"></a><br><sub>3. Deployment</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/4-data-flow.png"><img src="docs/diagrams/4-data-flow.png" alt="4. Data flow"></a><br><sub>4. Data flow</sub></td><td width="33%" valign="top"><a href="docs/diagrams/5-sequence.png"><img src="docs/diagrams/5-sequence.png" alt="5. Sequence"></a><br><sub>5. Sequence</sub></td><td width="33%" valign="top"><a href="docs/diagrams/6-use-cases.png"><img src="docs/diagrams/6-use-cases.png" alt="6. Use cases"></a><br><sub>6. Use cases</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/7-modules.png"><img src="docs/diagrams/7-modules.png" alt="7. Modules"></a><br><sub>7. Modules</sub></td><td width="33%" valign="top"><a href="docs/diagrams/8-data-model.png"><img src="docs/diagrams/8-data-model.png" alt="8. ERD"></a><br><sub>8. ERD</sub></td><td width="33%" valign="top"><a href="docs/diagrams/9-state-machines.png"><img src="docs/diagrams/9-state-machines.png" alt="9. State machines"></a><br><sub>9. State machines</sub></td></tr>
</table>
<!-- gallery:architecture:end -->

## Run it

```bash
docker compose up -d --build --wait     # Postgres, simulator (as demo-b2b.myshopify.com), migrate, web, worker
npx playwright test                     # 6 merchant journeys against the stack
open http://localhost:4400/_sim/admin/open   # opens the app the way the Shopify admin does
```

```bash
npm ci && npx prisma generate
npx vitest run                          # unit, contract and integration (needs the db service)
docker build -t b2b-rust -f docker/rust.Dockerfile docker
npm run test:functions                  # cargo build, trampoline, function-runner on every fixture
docker run --rm --network b2b-pricing_default -v "$PWD/loadtest:/s" grafana/k6 run /s/webhooks.js
npx vitest run --config vitest.load.config.ts tests/load/sync-drain.load.ts
docker compose --profile observability up -d   # Prometheus :9095, Grafana :3009
```

## Cloud version

Terraform (ECS Fargate web and worker, RDS, ALB, Secrets Manager) validates; not applied (costs money).

Cost estimate, AWS us-east-1:

| Item | Monthly |
|---|---|
| ECS Fargate: 2 web (0.5 vCPU, 1 GB) + 1 worker (0.25 vCPU, 0.5 GB) | ~$45 |
| RDS PostgreSQL db.t4g.small, Multi-AZ, 20 GB | ~$55 |
| ALB | ~$20 |
| NAT gateway (one) | ~$35 |
| CloudWatch logs, Secrets Manager | ~$5 |
| **Total** | **~$160** |

Shopify Functions and app extensions run on Shopify at no extra cost.

## Decisions

<!-- gallery:decisions:start -->
- [0001. Pricing logic in Rust Shopify Functions, admin on the React Router template](docs/adr/0001-functions-in-rust-app-on-react-router.md)
- [0002. Function schemas without a Partner login](docs/adr/0002-function-schemas-without-partner-login.md)
- [0003. Outbox table in Postgres instead of a message broker](docs/adr/0003-outbox-in-postgres.md)
- [0004. Admin API simulator that executes against Shopify's published schema](docs/adr/0004-admin-api-simulator-on-the-real-schema.md)
- [0005. All bundles in one cart transform metafield](docs/adr/0005-one-cart-transform-metafield.md)
<!-- gallery:decisions:end -->

## Limits

- Not deployed. Terraform (ECS Fargate web and worker, RDS, ALB, Secrets Manager) validates; applying it costs money.
- Not run in a real store yet: the checkout and theme extensions, the functions inside Shopify checkout, billing approval and webhook delivery. The simulator models them from the docs.
- The checkout block cannot see collections or customer tags, so it only shows progress for product-scoped rules for B2B or all buyers; the discount itself applies everywhere.
- Rate limits use Shopify's standard bucket (1000 points, 50/s refill); Plus stores get more.

### Live accounts (todo, needs the owner)

| Needs | Change |
|---|---|
| Shopify Partner account and a development store | `shopify app config link`, then `shopify app function schema` in both functions (commit the diff), `shopify app dev` |
| App hosting (AWS account) | `terraform apply` in `deploy/terraform`, secrets in Secrets Manager, `application_url` in `shopify.app.toml` |
| Billing in production | `SHOPIFY_BILLING_LIVE=1` after App Store review |
