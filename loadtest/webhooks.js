/* global __ENV */ // k6 runtime global
// Webhook ingest under load: HMAC-signed products/delete deliveries, about a third of
// them repeats of an earlier event id (Shopify delivers at least once).
// Run: docker run --rm --network b2b-pricing_default -v "$PWD/loadtest:/s" grafana/k6 run /s/webhooks.js
import http from "k6/http";
import crypto from "k6/crypto";
import { check } from "k6";
import { Counter } from "k6/metrics";
import exec from "k6/execution";

const APP = __ENV.APP_URL || "http://app:3000";
const SECRET = __ENV.SHOPIFY_API_SECRET || "sim_api_secret_local_only";
const RATE = Number(__ENV.RATE || 200);
const sent = new Counter("unique_events_sent");

export const options = {
  scenarios: {
    deliveries: { executor: "constant-arrival-rate", rate: RATE, timeUnit: "1s", duration: "60s", preAllocatedVUs: 50, maxVUs: 200 },
  },
  thresholds: {
    http_req_failed: ["rate<0.001"],
    http_req_duration: ["p(95)<200", "p(99)<500"],
  },
};

export default function () {
  // One delivery in three repeats the previous event id (i - 1 is never itself a repeat).
  const n = exec.scenario.iterationInTest;
  const repeat = n % 3 === 0 && n > 0;
  const eventId = `load-${repeat ? n - 1 : n}`;
  if (!repeat) sent.add(1);
  const body = JSON.stringify({ id: 900000 + (n % 5000) });
  const hmac = crypto.hmac("sha256", SECRET, body, "base64");
  const res = http.post(`${APP}/webhooks/products/delete`, body, {
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Topic": "products/delete",
      "X-Shopify-Hmac-Sha256": hmac,
      "X-Shopify-Shop-Domain": "demo-b2b.myshopify.com",
      "X-Shopify-API-Version": "2026-10",
      "X-Shopify-Webhook-Id": `wh-${eventId}`,
      "X-Shopify-Event-Id": eventId,
      "X-Shopify-Triggered-At": new Date().toISOString(),
    },
  });
  check(res, { "200": (r) => r.status === 200 });
}
