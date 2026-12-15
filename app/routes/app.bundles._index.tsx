import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { pct } from "../components/format";
import { StatusBadge } from "../components/StatusBadge";
import { bundlesService } from "../server/bundles.server";
import { requirePlan } from "../server/context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requirePlan(request);
  const bundles = await bundlesService(prisma).list(shop);
  return {
    bundles: bundles.map((b) => ({
      id: b.id,
      title: b.title,
      status: b.status,
      percentOff: Number(b.percentOff),
      components: b.components
        .map((c) => `${c.quantity} x ${c.label}`)
        .join(", "),
    })),
  };
};

export default function Bundles() {
  const { bundles } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Bundles">
      <s-button slot="primary-action" variant="primary" href="/app/bundles/new">
        New bundle
      </s-button>
      <s-section padding="none">
        {bundles.length === 0 ? (
          <s-box padding="large-200">
            <s-stack gap="base" alignItems="center">
              <s-heading>Sell kits without double stock counting</s-heading>
              <s-paragraph>
                A bundle product expands into its components at checkout, so
                inventory moves on the real items.
              </s-paragraph>
              <s-button variant="primary" href="/app/bundles/new">
                Create a bundle
              </s-button>
            </s-stack>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Bundle</s-table-header>
              <s-table-header>Contains</s-table-header>
              <s-table-header>Bundle discount</s-table-header>
              <s-table-header listSlot="secondary">Status</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {bundles.map((b) => (
                <s-table-row key={b.id}>
                  <s-table-cell>
                    <s-link href={`/app/bundles/${b.id}`}>{b.title}</s-link>
                  </s-table-cell>
                  <s-table-cell>{b.components}</s-table-cell>
                  <s-table-cell>
                    {b.percentOff ? pct(b.percentOff) : "None"}
                  </s-table-cell>
                  <s-table-cell>
                    <StatusBadge status={b.status} />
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
