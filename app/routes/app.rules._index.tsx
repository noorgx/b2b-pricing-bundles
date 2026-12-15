import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { ELIGIBILITY_LABEL, pct } from "../components/format";
import { StatusBadge } from "../components/StatusBadge";
import { requirePlan } from "../server/context.server";
import { rulesService } from "../server/rules.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requirePlan(request);
  const rules = await rulesService(prisma).list(shop);
  const pending = await prisma.syncJob.findMany({
    where: {
      shopDomain: shop,
      kind: "RULE_SYNC",
      status: { in: ["PENDING", "RUNNING", "DEAD"] },
    },
    select: { aggregateId: true, status: true },
  });
  return {
    rules: rules.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      eligibility: r.eligibility,
      targets: r.targets.length
        ? r.targets.map((t) => t.label).join(", ")
        : "All products",
      tiers: r.tiers
        .map((t) => `${t.minQuantity}+ ${pct(Number(t.percentOff))}`)
        .join(" / "),
      sync:
        pending.find((p) => p.aggregateId === r.id)?.status ??
        (r.shopifyDiscountId ? "DONE" : null),
    })),
  };
};

export default function Rules() {
  const { rules } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Pricing rules">
      <s-button slot="primary-action" variant="primary" href="/app/rules/new">
        New pricing rule
      </s-button>
      <s-section padding="none">
        {rules.length === 0 ? (
          <s-box padding="large-200">
            <s-stack gap="base" alignItems="center">
              <s-heading>Give wholesale buyers volume prices</s-heading>
              <s-paragraph>
                Set quantity tiers once. Shopify applies them at checkout for
                B2B buyers or tagged customers.
              </s-paragraph>
              <s-button variant="primary" href="/app/rules/new">
                Create a rule
              </s-button>
            </s-stack>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Rule</s-table-header>
              <s-table-header>Who</s-table-header>
              <s-table-header>Products</s-table-header>
              <s-table-header>Tiers</s-table-header>
              <s-table-header listSlot="secondary">Status</s-table-header>
              <s-table-header>Shopify</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {rules.map((r) => (
                <s-table-row key={r.id}>
                  <s-table-cell>
                    <s-link href={`/app/rules/${r.id}`}>{r.title}</s-link>
                  </s-table-cell>
                  <s-table-cell>
                    {ELIGIBILITY_LABEL[r.eligibility]}
                  </s-table-cell>
                  <s-table-cell>{r.targets}</s-table-cell>
                  <s-table-cell>{r.tiers}</s-table-cell>
                  <s-table-cell>
                    <StatusBadge status={r.status} />
                  </s-table-cell>
                  <s-table-cell>
                    {r.sync === "DONE" ? (
                      <s-text color="subdued">In sync</s-text>
                    ) : r.sync ? (
                      <StatusBadge status={r.sync} />
                    ) : (
                      <s-text color="subdued">Not sent</s-text>
                    )}
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
