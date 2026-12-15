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
import prisma from "../db.server";
import { ResourceSearch } from "../components/ResourceSearch";
import { submitForm } from "../components/submit-form";
import type { BundleInput } from "../domain/bundle";
import type { FieldErrors } from "../domain/pricing-rule";
import { bundlesService } from "../server/bundles.server";
import { formJson, requirePlan } from "../server/context.server";
import { toProblem } from "../server/errors";

type Status = "DRAFT" | "ACTIVE";
type Payload = BundleInput & {
  parentLabel: string;
  status: Status;
  version?: number;
};

const BLANK: Payload = {
  title: "",
  parentVariantId: "",
  parentLabel: "",
  percentOff: 0,
  components: [],
  status: "DRAFT",
};

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await requirePlan(request);
  if (params.id === "new") return { id: null, bundle: BLANK, broken: false };
  const b = await bundlesService(prisma).get(shop, params.id!);
  return {
    id: b.id,
    broken: b.status === "BROKEN",
    bundle: {
      title: b.title,
      parentVariantId: b.parentVariantId,
      parentLabel: b.title,
      percentOff: Number(b.percentOff),
      components: b.components.map((c) => ({
        variantId: c.variantId,
        label: c.label,
        quantity: c.quantity,
      })),
      status: (b.status === "ACTIVE" ? "ACTIVE" : "DRAFT") as Status,
      version: b.version,
    },
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { shop, actor } = await requirePlan(request);
  const service = bundlesService(prisma);
  const form = await request.formData();
  try {
    if (form.get("intent") === "delete") {
      await service.remove(shop, actor, params.id!);
      return redirect("/app/bundles");
    }
    const payload = formJson<Payload>(form);
    const input = {
      title: payload.title,
      parentVariantId: payload.parentVariantId,
      percentOff: payload.percentOff,
      components: payload.components,
      status: payload.status,
    };
    const version = payload.version;
    const existing =
      params.id === "new"
        ? undefined
        : { id: params.id!, version: version ?? 0 };
    const saved = await service.save(shop, actor, input, existing);
    return redirect(`/app/bundles/${saved.id}?saved=1`);
  } catch (err) {
    const problem = toProblem(err);
    if (problem.status === 500) throw err;
    return { problem };
  }
};

export default function BundleEditor() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();
  const [bundle, setBundle] = useState<Payload>(data.bundle);
  const errors: FieldErrors = result?.problem.errors ?? {};
  const set = <K extends keyof Payload>(key: K, value: Payload[K]) =>
    setBundle((b) => ({ ...b, [key]: value }));

  return (
    <s-page heading={data.id ? bundle.title : "New bundle"}>
      <s-link slot="breadcrumb-actions" href="/app/bundles">
        Bundles
      </s-link>
      {data.broken && (
        <s-banner tone="critical" heading="This bundle stopped working">
          A product it uses was deleted in Shopify. Replace the missing item and
          save to turn it back on.
        </s-banner>
      )}
      {params.get("saved") && !result && (
        <s-banner tone="success" heading="Saved">
          Active bundles reach the cart transform within seconds.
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

      <Form method="post" id="bundle-form">
        <input type="hidden" name="payload" value={JSON.stringify(bundle)} />
        <s-stack gap="base">
          <s-section heading="Bundle product">
            <s-stack gap="base">
              <s-text-field
                label="Title at checkout"
                value={bundle.title}
                error={errors.title}
                onInput={(e) => set("title", e.currentTarget.value)}
              />
              {bundle.parentVariantId ? (
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-text>Sold as: {bundle.parentLabel}</s-text>
                  <s-button
                    variant="tertiary"
                    onClick={() =>
                      setBundle((b) => ({
                        ...b,
                        parentVariantId: "",
                        parentLabel: "",
                      }))
                    }
                  >
                    Change
                  </s-button>
                </s-stack>
              ) : (
                <ResourceSearch
                  kind="variants"
                  label="The product variant buyers add to the cart"
                  selectedIds={bundle.components.map((c) => c.variantId)}
                  onPick={(i) =>
                    setBundle((b) => ({
                      ...b,
                      parentVariantId: i.id,
                      parentLabel: i.label,
                      title: b.title || i.label,
                    }))
                  }
                />
              )}
              {errors.parentVariantId && (
                <s-text tone="critical">{errors.parentVariantId}</s-text>
              )}
              <s-number-field
                label="Bundle discount"
                details="Taken off the component prices when the bundle is expanded or merged"
                suffix="%"
                min={0}
                max={100}
                step={1}
                value={String(bundle.percentOff)}
                error={errors.percentOff}
                onInput={(e) =>
                  set("percentOff", Number(e.currentTarget.value))
                }
              />
            </s-stack>
          </s-section>

          <s-section heading="Components">
            <s-stack gap="base">
              {bundle.components.map((c, i) => (
                <s-grid
                  key={c.variantId}
                  gridTemplateColumns="1fr 140px auto"
                  gap="base"
                  alignItems="end"
                >
                  <s-text>{c.label}</s-text>
                  <s-number-field
                    label="Quantity"
                    min={1}
                    max={2000}
                    value={String(c.quantity)}
                    error={
                      errors[`components.${i}.quantity`] ??
                      errors[`components.${i}.variantId`]
                    }
                    onInput={(e) =>
                      set(
                        "components",
                        bundle.components.map((x, j) =>
                          j === i
                            ? { ...x, quantity: Number(e.currentTarget.value) }
                            : x,
                        ),
                      )
                    }
                  />
                  <s-button
                    variant="tertiary"
                    tone="critical"
                    onClick={() =>
                      set(
                        "components",
                        bundle.components.filter((_, j) => j !== i),
                      )
                    }
                  >
                    Remove
                  </s-button>
                </s-grid>
              ))}
              {errors.components && (
                <s-text tone="critical">{errors.components}</s-text>
              )}
              <ResourceSearch
                kind="variants"
                label="Add a component"
                selectedIds={[
                  bundle.parentVariantId,
                  ...bundle.components.map((c) => c.variantId),
                ]}
                onPick={(i) =>
                  set("components", [
                    ...bundle.components,
                    { variantId: i.id, label: i.label, quantity: 1 },
                  ])
                }
              />
            </s-stack>
          </s-section>
        </s-stack>
      </Form>

      <s-section slot="aside" heading="Status">
        <s-select
          label="Status"
          value={bundle.status}
          onChange={(e) => set("status", e.currentTarget.value as Status)}
        >
          <s-option value="DRAFT">Draft</s-option>
          <s-option value="ACTIVE">Active at checkout</s-option>
        </s-select>
      </s-section>
      <s-section slot="aside" heading="At checkout">
        <s-unordered-list>
          <s-list-item>
            Bundle product in the cart: expanded into the components above.
          </s-list-item>
          <s-list-item>
            Components added from the bundle block on the product page: merged
            into one bundle line.
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <s-button
        slot="primary-action"
        variant="primary"
        loading={navigation.state === "submitting" || undefined}
        onClick={() => submitForm("bundle-form")}
      >
        Save
      </s-button>
      {data.id && (
        <s-button
          slot="secondary-actions"
          tone="critical"
          onClick={() => submitForm("bundle-form", "delete")}
        >
          Delete
        </s-button>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
