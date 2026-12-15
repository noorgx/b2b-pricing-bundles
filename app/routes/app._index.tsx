import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { ago } from "../components/format";
import { StatusBadge } from "../components/StatusBadge";
import { requirePlan } from "../server/context.server";
import { limitsFor } from "../server/plans";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop, plan } = await requirePlan(request);
  const [activeRules, rules, activeBundles, broken, jobs, audit] =
    await Promise.all([
      prisma.pricingRule.count({
        where: { shopDomain: shop, status: "ACTIVE", deletedAt: null },
      }),
      prisma.pricingRule.count({
        where: { shopDomain: shop, deletedAt: null },
      }),
      prisma.bundle.count({
        where: { shopDomain: shop, status: "ACTIVE", deletedAt: null },
      }),
      prisma.bundle.count({
        where: { shopDomain: shop, status: "BROKEN", deletedAt: null },
      }),
      prisma.syncJob.groupBy({
        by: ["status"],
        where: { shopDomain: shop },
        _count: true,
      }),
      prisma.auditLog.findMany({
        where: { shopDomain: shop },
        orderBy: { at: "desc" },
        take: 8,
      }),
    ]);
  const count = (s: string) => jobs.find((j) => j.status === s)?._count ?? 0;
  return {
    plan,
    limits: limitsFor(plan),
    activeRules,
    rules,
    activeBundles,
    broken,
    pending: count("PENDING") + count("RUNNING"),
    dead: count("DEAD"),
    audit: audit.map((a) => ({ ...a, at: a.at.toISOString() })),
  };
};

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <s-section>
      <s-stack gap="small-200">
        <s-text color="subdued">{label}</s-text>
        <s-heading>{value}</s-heading>
        <s-text color="subdued">{detail}</s-text>
      </s-stack>
    </s-section>
  );
}

export default function Overview() {
  const d = useLoaderData<typeof loader>();
  return (
    <s-page heading="B2B pricing and bundles">
      <s-button slot="primary-action" variant="primary" href="/app/rules/new">
        New pricing rule
      </s-button>
      <s-button slot="secondary-actions" href="/app/bundles/new">
        New bundle
      </s-button>

      {d.broken > 0 && (
        <s-banner
          tone="critical"
          heading={`${d.broken} bundle${d.broken > 1 ? "s" : ""} stopped working`}
        >
          A product in the bundle was deleted in Shopify. The bundle was removed
          from checkout. Open Bundles to fix it.
        </s-banner>
      )}
      {d.dead > 0 && (
        <s-banner
          tone="warning"
          heading={`${d.dead} change${d.dead > 1 ? "s" : ""} did not reach Shopify`}
        >
          Shopify rejected the change after retries.{" "}
          <s-link href="/app/sync">Review and retry</s-link>
        </s-banner>
      )}

      <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
        <Stat
          label="Active pricing rules"
          value={`${d.activeRules} / ${d.limits.activeRules}`}
          detail={`${d.rules} rules in total`}
        />
        <Stat
          label="Active bundles"
          value={`${d.activeBundles} / ${d.limits.activeBundles}`}
          detail="Expanded and merged at checkout"
        />
        <Stat
          label="Waiting to sync"
          value={String(d.pending)}
          detail="Changes on their way to Shopify"
        />
        <Stat
          label="Plan"
          value={d.plan === "GROWTH" ? "Growth" : "Starter"}
          detail="Billed by Shopify, 14-day trial"
        />
      </s-grid>

      <s-section heading="Recent changes">
        {d.audit.length === 0 ? (
          <s-paragraph>
            No changes yet. Create a pricing rule to give B2B buyers volume
            prices.
          </s-paragraph>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Change</s-table-header>
              <s-table-header>By</s-table-header>
              <s-table-header>When</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {d.audit.map((a) => (
                <s-table-row key={a.id}>
                  <s-table-cell>
                    <s-stack
                      direction="inline"
                      gap="small-200"
                      alignItems="center"
                    >
                      <s-text>{a.action.replace(".", " ")}</s-text>
                      {a.action.endsWith("broken") && (
                        <StatusBadge status="BROKEN" />
                      )}
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>{a.actor}</s-table-cell>
                  <s-table-cell>{ago(a.at)}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <s-section slot="aside" heading="How prices reach checkout">
        <s-unordered-list>
          <s-list-item>
            Rules become Shopify automatic discounts run by a Rust function.
          </s-list-item>
          <s-list-item>
            Bundles feed one cart transform that expands and merges lines.
          </s-list-item>
          <s-list-item>
            Changes queue first, then sync with retries. Nothing is lost if
            Shopify is slow.
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
