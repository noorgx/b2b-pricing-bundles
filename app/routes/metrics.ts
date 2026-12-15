import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { metrics } from "../server/observability/metrics.server";

/** Prometheus scrape endpoint, bearer token protected (METRICS_TOKEN). */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const token = process.env.METRICS_TOKEN;
  if (!token || request.headers.get("authorization") !== `Bearer ${token}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const depth = await prisma.syncJob.groupBy({ by: ["status"], _count: true });
  metrics.queueDepth.reset();
  for (const row of depth)
    metrics.queueDepth.set({ status: row.status }, row._count);
  return new Response(await metrics.registry.metrics(), {
    headers: { "content-type": metrics.registry.contentType },
  });
};
