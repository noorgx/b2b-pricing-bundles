import prisma from "../db.server";

/** Readiness: the database answers. Used by the load balancer and compose healthchecks. */
export const loader = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
};
