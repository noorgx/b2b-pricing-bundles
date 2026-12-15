// Prometheus metrics, served at /metrics (bearer token) by app/routes/metrics.ts.
import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from "prom-client";

const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: "b2b_" });

export const metrics = {
  registry,
  jobs: new Counter({
    name: "b2b_sync_jobs_total",
    help: "Outbox jobs by kind and outcome (done, retry, dead)",
    labelNames: ["kind", "outcome"],
    registers: [registry],
  }),
  jobSeconds: new Histogram({
    name: "b2b_sync_job_seconds",
    help: "Time to run one outbox job, Shopify calls included",
    labelNames: ["kind"],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  }),
  queueDepth: new Gauge({
    name: "b2b_sync_queue_depth",
    help: "Outbox jobs by status",
    labelNames: ["status"],
    registers: [registry],
  }),
  webhooks: new Counter({
    name: "b2b_webhooks_total",
    help: "Webhook deliveries by topic and result (processed, duplicate, rejected)",
    labelNames: ["topic", "result"],
    registers: [registry],
  }),
  httpSeconds: new Histogram({
    name: "b2b_http_request_seconds",
    help: "App request duration",
    labelNames: ["route", "status"],
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  }),
};
