import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { BILLING_IS_TEST, GROWTH_PLAN, STARTER_PLAN } from "../shopify.server";
import { requirePlan } from "../server/context.server";
import { PLANS } from "../server/plans";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { plan } = await requirePlan(request);
  return { plan };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing } = await requirePlan(request);
  const form = await request.formData();
  const plan = form.get("plan") === "GROWTH" ? GROWTH_PLAN : STARTER_PLAN;
  // Sends the merchant to Shopify's charge approval page and back.
  return billing.request({ plan, isTest: BILLING_IS_TEST });
};

export default function Plan() {
  const { plan } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Plan">
      {plan === "NONE" && (
        <s-banner tone="info" heading="Choose a plan to start">
          Both plans start with a 14-day free trial. Shopify bills the plan on
          your store invoice.
        </s-banner>
      )}
      <s-grid gridTemplateColumns="1fr 1fr" gap="base">
        {(["STARTER", "GROWTH"] as const).map((key) => {
          const p = PLANS[key];
          const current = plan === key;
          return (
            <s-section key={key} heading={p.name}>
              <s-stack gap="base">
                <s-heading>${p.priceUsd} / 30 days</s-heading>
                <s-unordered-list>
                  <s-list-item>
                    {p.activeRules} active pricing rules
                  </s-list-item>
                  <s-list-item>{p.activeBundles} active bundles</s-list-item>
                  <s-list-item>B2B, tag and quantity tier pricing</s-list-item>
                </s-unordered-list>
                {current ? (
                  <s-badge tone="success">Current plan</s-badge>
                ) : (
                  <Form method="post">
                    <input type="hidden" name="plan" value={key} />
                    <s-button
                      type="submit"
                      variant={key === "GROWTH" ? "primary" : "secondary"}
                    >
                      {plan === "NONE"
                        ? `Start ${p.name} trial`
                        : `Switch to ${p.name}`}
                    </s-button>
                  </Form>
                )}
              </s-stack>
            </s-section>
          );
        })}
      </s-grid>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
