// Outbox worker process: `node build/worker.mjs`. Runs beside the web process, scales horizontally
// (SKIP LOCKED claims), and stops cleanly on SIGTERM after the current batch.
import prisma from "./db.server";
import { createAdminGateway } from "./server/admin/gateway";
import { log } from "./server/observability/log.server";
import { createWorker } from "./server/sync/worker.server";
import { unauthenticated } from "./shopify.server";

const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 1000);
const BATCH = Number(process.env.WORKER_BATCH ?? 10);

const worker = createWorker(prisma, async (shop) => {
  // Offline session stored at install; refreshed by the library when it expires.
  const { admin } = await unauthenticated.admin(shop);
  return createAdminGateway(admin.graphql as never);
});

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    log.info("worker.stopping", { signal });
    stopping = true;
  });
}

log.info("worker.started", { pollMs: POLL_MS, batch: BATCH });
while (!stopping) {
  try {
    const ran = await worker.tick(BATCH);
    if (ran === 0) await new Promise((r) => setTimeout(r, POLL_MS));
  } catch (err) {
    log.error("worker.tick_failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    await new Promise((r) => setTimeout(r, POLL_MS * 5));
  }
}
await prisma.$disconnect();
log.info("worker.stopped");
