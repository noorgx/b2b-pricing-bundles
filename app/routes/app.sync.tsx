import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { ago } from "../components/format";
import { StatusBadge } from "../components/StatusBadge";
import { requirePlan } from "../server/context.server";
import { createWorker } from "../server/sync/worker.server";

const KIND_LABEL = {
  RULE_SYNC: "Pricing rule",
  BUNDLE_SYNC: "Bundles",
  CART_TRANSFORM_ENSURE: "Cart transform",
  VARIANT_DELETED: "Deleted product check",
} as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requirePlan(request);
  const jobs = await prisma.syncJob.findMany({
    where: { shopDomain: shop },
    orderBy: [{ createdAt: "desc" }],
    take: 50,
  });
  const rules = await prisma.pricingRule.findMany({
    where: {
      shopDomain: shop,
      id: {
        in: jobs
          .filter((j) => j.kind === "RULE_SYNC")
          .map((j) => j.aggregateId),
      },
    },
    select: { id: true, title: true },
  });
  return {
    jobs: jobs.map((j) => ({
      id: j.id,
      kind: j.kind,
      what:
        j.kind === "RULE_SYNC"
          ? (rules.find((r) => r.id === j.aggregateId)?.title ?? "Deleted rule")
          : KIND_LABEL[j.kind],
      status: j.status,
      attempts: j.attempts,
      lastError: j.lastError?.startsWith("superseded")
        ? "Covered by a newer sync"
        : j.lastError,
      createdAt: j.createdAt.toISOString(),
      runAfter: j.runAfter.toISOString(),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await requirePlan(request);
  const form = await request.formData();
  const id = String(form.get("jobId"));
  // The worker process picks the job up on its next poll.
  await createWorker(prisma, async () => {
    throw new Error("not used");
  }).retryDead(shop, id);
  return { retried: id };
};

export default function Sync() {
  const { jobs } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Sync status">
      <s-section padding="none">
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">Change</s-table-header>
            <s-table-header>Status</s-table-header>
            <s-table-header>Tries</s-table-header>
            <s-table-header>Queued</s-table-header>
            <s-table-header>Detail</s-table-header>
            <s-table-header>Action</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {jobs.map((j) => (
              <s-table-row key={j.id}>
                <s-table-cell>{j.what}</s-table-cell>
                <s-table-cell>
                  <StatusBadge status={j.status} />
                </s-table-cell>
                <s-table-cell>{j.attempts}</s-table-cell>
                <s-table-cell>{ago(j.createdAt)}</s-table-cell>
                <s-table-cell>
                  {j.status === "PENDING" && j.attempts > 0
                    ? `Retry ${ago(j.runAfter).replace(" ago", "")}: ${j.lastError}`
                    : (j.lastError ?? "")}
                </s-table-cell>
                <s-table-cell>
                  {j.status === "DEAD" && (
                    <Form method="post">
                      <input type="hidden" name="jobId" value={j.id} />
                      <s-button type="submit" variant="secondary">
                        Retry
                      </s-button>
                    </Form>
                  )}
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </s-section>
      <s-section slot="aside" heading="How syncing works">
        <s-paragraph>
          Every change is saved with a sync job in one step. A worker sends it
          to Shopify, retrying with growing waits when Shopify is busy. After 8
          failed tries, or when Shopify rejects the change, it stops here so you
          can retry.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
