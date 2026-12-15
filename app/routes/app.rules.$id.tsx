import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { RuleStatus } from "@prisma/client";
import prisma from "../db.server";
import { pct } from "../components/format";
import { submitForm } from "../components/submit-form";
import { ResourceSearch } from "../components/ResourceSearch";
import { StatusBadge } from "../components/StatusBadge";
import {
  previewPercentOff,
  type Eligibility,
  type FieldErrors,
  type PricingRuleInput,
  type TargetInput,
  type TierInput,
} from "../domain/pricing-rule";
import { formJson, requirePlan } from "../server/context.server";
import { toProblem } from "../server/errors";
import { rulesService, toRuleInput } from "../server/rules.server";

type Payload = PricingRuleInput & { status: RuleStatus; version?: number };

const BLANK: Payload = {
  title: "",
  eligibility: "B2B_ONLY",
  customerTags: [],
  targets: [],
  tiers: [
    { minQuantity: 10, percentOff: 5 },
    { minQuantity: 50, percentOff: 10 },
  ],
  status: "DRAFT",
};

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await requirePlan(request);
  if (params.id === "new")
    return {
      id: null,
      rule: BLANK,
      status: "DRAFT" as RuleStatus,
      discountId: null,
    };
  const rule = await rulesService(prisma).get(shop, params.id!);
  return {
    id: rule.id,
    rule: { ...toRuleInput(rule), status: rule.status, version: rule.version },
    status: rule.status,
    discountId: rule.shopifyDiscountId,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { shop, actor } = await requirePlan(request);
  const service = rulesService(prisma);
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    if (intent === "delete") {
      await service.remove(shop, actor, params.id!);
      return redirect("/app/rules");
    }
    const payload = formJson<Payload>(form);
    const existing =
      params.id === "new"
        ? undefined
        : { id: params.id!, version: payload.version ?? 0 };
    const saved = await service.save(shop, actor, payload, existing);
    return redirect(`/app/rules/${saved.id}?saved=1`);
  } catch (err) {
    const problem = toProblem(err);
    if (problem.status === 500) throw err;
    return { problem };
  }
};

export default function RuleEditor() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();
  const [rule, setRule] = useState<Payload>(data.rule);
  const [tagDraft, setTagDraft] = useState("");
  const [previewQty, setPreviewQty] = useState(25);
  const errors: FieldErrors = result?.problem.errors ?? {};
  const saving = navigation.state === "submitting";

  const set = <K extends keyof Payload>(key: K, value: Payload[K]) =>
    setRule((r) => ({ ...r, [key]: value }));
  const setTier = (i: number, patch: Partial<TierInput>) =>
    set(
      "tiers",
      rule.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)),
    );
  const addTarget = (t: TargetInput) => set("targets", [...rule.targets, t]);
  const tierError =
    Object.entries(errors).find(([k]) => k.startsWith("tiers."))?.[1] ??
    errors.tiers;
  const previewPct = previewPercentOff(rule.tiers, previewQty);

  return (
    <s-page
      heading={data.id ? rule.title || "Pricing rule" : "New pricing rule"}
    >
      <s-link slot="breadcrumb-actions" href="/app/rules">
        Rules
      </s-link>
      {data.id && (
        <s-badge
          slot="accessory"
          tone={data.status === "ACTIVE" ? "success" : "neutral"}
        >
          {data.status.toLowerCase()}
        </s-badge>
      )}

      {params.get("saved") && !result && (
        <s-banner tone="success" heading="Saved">
          {data.status === "DRAFT"
            ? "The draft is stored here only. Set it to active to send it to Shopify."
            : "The change is queued and reaches Shopify within seconds. Sync status shows each step."}
        </s-banner>
      )}
      {result?.problem && (
        <s-banner
          tone={result.problem.status === 409 ? "warning" : "critical"}
          heading={result.problem.title}
        >
          {result.problem.detail}
        </s-banner>
      )}

      <Form method="post" id="rule-form">
        <input type="hidden" name="payload" value={JSON.stringify(rule)} />
        <s-stack gap="base">
          <s-section heading="Rule">
            <s-stack gap="base">
              <s-text-field
                label="Title"
                details="Shown to buyers next to the discount at checkout"
                value={rule.title}
                error={errors.title}
                onInput={(e) => set("title", e.currentTarget.value)}
              />
              <s-select
                label="Who gets these prices"
                value={rule.eligibility}
                error={errors.eligibility}
                onChange={(e) =>
                  set("eligibility", e.currentTarget.value as Eligibility)
                }
              >
                <s-option value="B2B_ONLY">
                  Buyers purchasing for a B2B company
                </s-option>
                <s-option value="TAGGED_CUSTOMERS">
                  Customers with one of these tags
                </s-option>
                <s-option value="EVERYONE">Everyone</s-option>
              </s-select>
              {rule.eligibility === "TAGGED_CUSTOMERS" && (
                <s-stack gap="small-200">
                  <s-stack direction="inline" gap="small-200" alignItems="end">
                    <s-text-field
                      label="Customer tag"
                      value={tagDraft}
                      error={errors.customerTags}
                      onInput={(e) => setTagDraft(e.currentTarget.value)}
                    />
                    <s-button
                      onClick={() => {
                        if (tagDraft.trim())
                          set("customerTags", [
                            ...rule.customerTags,
                            tagDraft.trim(),
                          ]);
                        setTagDraft("");
                      }}
                    >
                      Add tag
                    </s-button>
                  </s-stack>
                  <s-stack direction="inline" gap="small-200">
                    {rule.customerTags.map((tag) => (
                      <s-clickable-chip
                        key={tag}
                        removable
                        onRemove={() =>
                          set(
                            "customerTags",
                            rule.customerTags.filter((t) => t !== tag),
                          )
                        }
                      >
                        {tag}
                      </s-clickable-chip>
                    ))}
                  </s-stack>
                </s-stack>
              )}
            </s-stack>
          </s-section>

          <s-section heading="Quantity tiers">
            <s-stack gap="base">
              <s-paragraph>
                Quantities of all products in this rule add up, so a buyer can
                mix 30 of one blend and 20 of another to reach the 50 tier.
              </s-paragraph>
              {rule.tiers.map((tier, i) => (
                <s-grid
                  key={i}
                  gridTemplateColumns="1fr 1fr auto"
                  gap="base"
                  alignItems="end"
                >
                  <s-number-field
                    label="From quantity"
                    min={1}
                    step={1}
                    value={String(tier.minQuantity)}
                    error={errors[`tiers.${i}.minQuantity`]}
                    onInput={(e) =>
                      setTier(i, { minQuantity: Number(e.currentTarget.value) })
                    }
                  />
                  <s-number-field
                    label="Discount"
                    suffix="%"
                    min={0.01}
                    max={100}
                    step={0.5}
                    value={String(tier.percentOff)}
                    error={errors[`tiers.${i}.percentOff`]}
                    onInput={(e) =>
                      setTier(i, { percentOff: Number(e.currentTarget.value) })
                    }
                  />
                  <s-button
                    variant="tertiary"
                    tone="critical"
                    accessibilityLabel={`Remove tier ${i + 1}`}
                    disabled={rule.tiers.length === 1}
                    onClick={() =>
                      set(
                        "tiers",
                        rule.tiers.filter((_, j) => j !== i),
                      )
                    }
                  >
                    Remove
                  </s-button>
                </s-grid>
              ))}
              {tierError && <s-text tone="critical">{tierError}</s-text>}
              <s-button
                disabled={rule.tiers.length >= 10}
                onClick={() => {
                  const last = rule.tiers.at(-1) ?? {
                    minQuantity: 0,
                    percentOff: 0,
                  };
                  set("tiers", [
                    ...rule.tiers,
                    {
                      minQuantity: last.minQuantity * 2 || 10,
                      percentOff: last.percentOff + 5,
                    },
                  ]);
                }}
              >
                Add tier
              </s-button>
            </s-stack>
          </s-section>

          <s-section heading="Products">
            <s-stack gap="base">
              <s-paragraph>
                Leave empty to apply the tiers to every product.
              </s-paragraph>
              <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                <ResourceSearch
                  kind="products"
                  label="Add products"
                  selectedIds={rule.targets.map((t) => t.gid)}
                  onPick={(i) =>
                    addTarget({ kind: "PRODUCT", gid: i.id, label: i.label })
                  }
                />
                <ResourceSearch
                  kind="collections"
                  label="Add collections"
                  selectedIds={rule.targets.map((t) => t.gid)}
                  onPick={(i) =>
                    addTarget({ kind: "COLLECTION", gid: i.id, label: i.label })
                  }
                />
              </s-grid>
              {errors.targets && (
                <s-text tone="critical">{errors.targets}</s-text>
              )}
              <s-stack direction="inline" gap="small-200">
                {rule.targets.map((t) => (
                  <s-clickable-chip
                    key={t.gid}
                    removable
                    onRemove={() =>
                      set(
                        "targets",
                        rule.targets.filter((x) => x.gid !== t.gid),
                      )
                    }
                  >
                    {t.kind === "COLLECTION"
                      ? `Collection: ${t.label}`
                      : t.label}
                  </s-clickable-chip>
                ))}
              </s-stack>
            </s-stack>
          </s-section>
        </s-stack>
      </Form>

      <s-section slot="aside" heading="Price preview">
        <s-stack gap="base">
          <s-number-field
            label="Units in the cart"
            min={1}
            value={String(previewQty)}
            onInput={(e) => setPreviewQty(Number(e.currentTarget.value) || 0)}
          />
          <s-text>
            {previewPct > 0
              ? `${pct(previewPct)} off each unit`
              : "No tier reached, list price applies"}
          </s-text>
          <s-stack gap="small-200">
            {[...rule.tiers]
              .sort((a, b) => a.minQuantity - b.minQuantity)
              .map((t) => (
                <s-stack
                  key={`${t.minQuantity}-${t.percentOff}`}
                  direction="inline"
                  justifyContent="space-between"
                >
                  <s-text>{t.minQuantity}+ units</s-text>
                  <s-text>{pct(t.percentOff)} off</s-text>
                </s-stack>
              ))}
          </s-stack>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Status">
        <s-stack gap="base">
          <s-select
            label="Status"
            value={rule.status}
            onChange={(e) => set("status", e.currentTarget.value as RuleStatus)}
          >
            <s-option value="DRAFT">Draft, not sent to Shopify</s-option>
            <s-option value="ACTIVE">Active at checkout</s-option>
            <s-option value="PAUSED">Paused</s-option>
          </s-select>
          {data.discountId ? (
            <s-text color="subdued">
              Shopify discount {data.discountId.split("/").pop()}
            </s-text>
          ) : (
            <StatusBadge status="DRAFT" />
          )}
        </s-stack>
      </s-section>

      <s-button
        slot="primary-action"
        variant="primary"
        loading={saving || undefined}
        onClick={() => submitForm("rule-form")}
      >
        Save
      </s-button>
      {data.id && (
        <s-button
          slot="secondary-actions"
          tone="critical"
          onClick={() => submitForm("rule-form", "delete")}
        >
          Delete
        </s-button>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
