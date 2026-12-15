# 0003. Outbox table in Postgres instead of a message broker

Date: 2026-12-16. Status: accepted.

## Context
- Every rule or bundle change must reach Shopify (discount mutation, metafield write). Shopify can be slow, throttle (cost bucket), or fail.
- A change saved in the app must never be lost, and must not be applied twice in a way that creates duplicate discounts.

## Options
| Option | Exactly-once effect | Extra infra | Notes |
|---|---|---|---|
| Call Shopify inside the request | no: a crash after commit loses the sync | none | slow saves, throttling hits the merchant |
| SQS / Redis queue | needs an outbox anyway to avoid dual writes | yes | more moving parts at this volume |
| Outbox table + `FOR UPDATE SKIP LOCKED` worker | yes, change and job commit together | none | Postgres is already there |

## Decision
Outbox table (`SyncJob`) written in the same transaction as the change; a separate worker process claims jobs with `SKIP LOCKED`.
- Jobs push the current state of their aggregate, so re-runs and out-of-order runs are harmless.
- `dedupeKey` unique: the same change never queues twice.
- Backoff 2^n s with full jitter, capped at 10 min; Shopify's THROTTLED answer waits at least the bucket refill time.
- DEAD after 8 tries or when Shopify returns userErrors (permanent); replay from the Sync status page.
- Bundle syncs per shop coalesce: one run covers every queued bundle change.
- Inbox table (`WebhookEvent`) does the same for incoming webhooks: event id insert and effect in one transaction.

## Consequences
- Throughput is bounded by Postgres and Shopify's rate limit, not by the queue. Load test: see README.
- Moving to SQS later means swapping the claim loop; the outbox stays.
