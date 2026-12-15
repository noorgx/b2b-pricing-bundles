// Outbox writes. Always called inside the transaction that changed the data,
// so a committed change always has a job and a rolled-back change never does.
import type { JobKind, Prisma } from "@prisma/client";

export async function enqueue(
  tx: Prisma.TransactionClient,
  shopDomain: string,
  kind: JobKind,
  aggregateId: string,
  version: number | string,
) {
  // The same change never queues twice: dedupeKey is unique.
  await tx.syncJob.upsert({
    where: { dedupeKey: `${kind}:${aggregateId}:${version}` },
    create: {
      shopDomain,
      kind,
      aggregateId,
      dedupeKey: `${kind}:${aggregateId}:${version}`,
    },
    update: {},
  });
}
