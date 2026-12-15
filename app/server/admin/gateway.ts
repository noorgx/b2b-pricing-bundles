// Port to the Shopify Admin API. Services and the worker depend on AdminGateway,
// never on the Shopify client, so tests can run against the simulator or a fake.
import type { BundleConfiguration } from "../../domain/bundle";
import type { FunctionConfiguration } from "../../domain/pricing-rule";
import {
  APP_INSTALLATION,
  CART_TRANSFORMS,
  CART_TRANSFORM_CREATE,
  DISCOUNT_ACTIVATE,
  DISCOUNT_CREATE,
  DISCOUNT_DEACTIVATE,
  DISCOUNT_DELETE,
  DISCOUNT_UPDATE,
  METAFIELDS_SET,
  NODES_EXIST,
  SEARCH_COLLECTIONS,
  SEARCH_PRODUCTS,
  SEARCH_VARIANTS,
} from "./documents";

export const CONFIG_NAMESPACE = "$app";
export const CONFIG_KEY = "function-configuration";

/** Worth retrying: throttling, 5xx, timeouts, network errors, stale metafield digest. */
export class RetryableAdminError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "RetryableAdminError";
  }
}

/** Shopify's rate limit: not a failure, wait for the bucket to refill. */
export class ThrottledAdminError extends RetryableAdminError {
  constructor(retryAfterMs: number) {
    super("Waiting for the Shopify rate limit", retryAfterMs);
    this.name = "ThrottledAdminError";
  }
}

/** Shopify rejected the input. Retrying the same request will not help. */
export class PermanentAdminError extends Error {
  constructor(
    message: string,
    readonly userErrors: {
      field?: string[] | null;
      message: string;
      code?: string | null;
    }[] = [],
  ) {
    super(message);
    this.name = "PermanentAdminError";
  }
}

export interface PickerItem {
  id: string;
  label: string;
  detail?: string;
}

export interface AdminGateway {
  createTierDiscount(
    title: string,
    config: FunctionConfiguration,
  ): Promise<string>;
  updateTierDiscount(
    id: string,
    title: string,
    config: FunctionConfiguration,
  ): Promise<void>;
  setDiscountActive(id: string, active: boolean): Promise<void>;
  /** Returns false when the discount was already gone. */
  deleteDiscount(id: string): Promise<boolean>;
  /** Creates the shop's single cart transform if missing; returns its id and the config digest. */
  ensureCartTransform(): Promise<{ id: string; compareDigest: string | null }>;
  setBundleConfiguration(
    cartTransformId: string,
    config: BundleConfiguration,
    compareDigest: string | null,
  ): Promise<void>;
  search(
    kind: "products" | "collections" | "variants",
    query: string,
  ): Promise<PickerItem[]>;
  /**
   * Storefront and checkout summary. Theme blocks read app.metafields.pricing.<key> (app installation);
   * the checkout extension reads $app:<key> on the shop.
   */
  setStorefrontSummary(key: "tiers" | "bundles", value: unknown): Promise<void>;
  /** Which of these ids still exist in the shop. */
  existingIds(ids: string[]): Promise<Set<string>>;
}

/** The part of the Shopify admin client the gateway uses (admin.graphql). */
export type GraphqlFn = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) => Promise<Response>;

interface GraphqlBody<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[] | string;
  extensions?: {
    cost?: {
      requestedQueryCost?: number;
      throttleStatus?: { currentlyAvailable: number; restoreRate: number };
    };
  };
}

type UserErrors = {
  field?: string[] | null;
  message: string;
  code?: string | null;
}[];

const TIMEOUT_MS = Number(process.env.ADMIN_TIMEOUT_MS ?? 10_000);

export function createAdminGateway(graphql: GraphqlFn): AdminGateway {
  async function call<T>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<T> {
    let response: Response;
    try {
      response = await withTimeout(graphql(query, { variables }), TIMEOUT_MS);
    } catch (err) {
      throw classifyThrown(err);
    }
    if (response.status === 429)
      throw new ThrottledAdminError(retryAfter(response) ?? 1000);
    if (response.status >= 500) {
      throw new RetryableAdminError(
        `Admin API HTTP ${response.status}`,
        retryAfter(response),
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new PermanentAdminError(
        `Admin API HTTP ${response.status}: app access was revoked or scopes are missing`,
      );
    }
    const body = (await response.json()) as GraphqlBody<T>;
    if (body.errors) {
      const errors =
        typeof body.errors === "string"
          ? [{ message: body.errors }]
          : body.errors;
      if (
        errors.some(
          (e) => "extensions" in e && e.extensions?.code === "THROTTLED",
        )
      ) {
        throw new ThrottledAdminError(refillMs(body.extensions?.cost));
      }
      throw new PermanentAdminError(errors.map((e) => e.message).join("; "));
    }
    return body.data as T;
  }

  function check(userErrors: UserErrors | undefined, what: string) {
    if (!userErrors?.length) return;
    if (userErrors.some((e) => e.code === "STALE_OBJECT")) {
      throw new RetryableAdminError(
        `${what}: configuration changed meanwhile`,
        0,
      );
    }
    throw new PermanentAdminError(
      `${what}: ${userErrors.map((e) => e.message).join("; ")}`,
      userErrors,
    );
  }

  const discountInput = (title: string, config: FunctionConfiguration) => ({
    title,
    functionHandle: "tier-discount",
    discountClasses: ["PRODUCT"],
    combinesWith: {
      orderDiscounts: true,
      productDiscounts: false,
      shippingDiscounts: true,
    },
    metafields: [
      {
        namespace: CONFIG_NAMESPACE,
        key: CONFIG_KEY,
        type: "json",
        value: JSON.stringify(config),
      },
    ],
  });

  return {
    async createTierDiscount(title, config) {
      const data = await call<{
        discountAutomaticAppCreate: {
          automaticAppDiscount: { discountId: string } | null;
          userErrors: UserErrors;
        };
      }>(DISCOUNT_CREATE, {
        discount: {
          ...discountInput(title, config),
          startsAt: new Date().toISOString(),
        },
      });
      check(data.discountAutomaticAppCreate.userErrors, "Create discount");
      return data.discountAutomaticAppCreate.automaticAppDiscount!.discountId;
    },

    async updateTierDiscount(id, title, config) {
      const data = await call<{
        discountAutomaticAppUpdate: { userErrors: UserErrors };
      }>(DISCOUNT_UPDATE, {
        id,
        discount: discountInput(title, config),
      });
      check(data.discountAutomaticAppUpdate.userErrors, "Update discount");
    },

    async setDiscountActive(id, active) {
      const data = await call<Record<string, { userErrors: UserErrors }>>(
        active ? DISCOUNT_ACTIVATE : DISCOUNT_DEACTIVATE,
        { id },
      );
      check(
        Object.values(data)[0]?.userErrors,
        active ? "Activate discount" : "Deactivate discount",
      );
    },

    async deleteDiscount(id) {
      const data = await call<{
        discountAutomaticDelete: {
          deletedAutomaticDiscountId: string | null;
          userErrors: UserErrors;
        };
      }>(DISCOUNT_DELETE, { id });
      const errors = data.discountAutomaticDelete.userErrors;
      // Deleted by the merchant in Shopify admin already: the goal is reached.
      if (errors.some((e) => /does not exist|not found/i.test(e.message)))
        return false;
      check(errors, "Delete discount");
      return true;
    },

    async ensureCartTransform() {
      const existing = await call<{
        cartTransforms: {
          nodes: {
            id: string;
            functionId: string;
            config: { compareDigest: string } | null;
          }[];
        };
      }>(CART_TRANSFORMS);
      const found = existing.cartTransforms.nodes[0];
      if (found)
        return {
          id: found.id,
          compareDigest: found.config?.compareDigest ?? null,
        };
      const created = await call<{
        cartTransformCreate: {
          cartTransform: { id: string } | null;
          userErrors: UserErrors;
        };
      }>(CART_TRANSFORM_CREATE, {
        metafields: [
          {
            namespace: CONFIG_NAMESPACE,
            key: CONFIG_KEY,
            type: "json",
            value: JSON.stringify({ bundles: [] }),
          },
        ],
      });
      const errors = created.cartTransformCreate.userErrors;
      if (errors.some((e) => e.code === "FUNCTION_ALREADY_REGISTERED")) {
        throw new RetryableAdminError(
          "Cart transform was created by a parallel job",
          0,
        );
      }
      check(errors, "Create cart transform");
      return {
        id: created.cartTransformCreate.cartTransform!.id,
        compareDigest: null,
      };
    },

    async setBundleConfiguration(cartTransformId, config, compareDigest) {
      const data = await call<{ metafieldsSet: { userErrors: UserErrors } }>(
        METAFIELDS_SET,
        {
          metafields: [
            {
              ownerId: cartTransformId,
              namespace: CONFIG_NAMESPACE,
              key: CONFIG_KEY,
              type: "json",
              value: JSON.stringify(config),
              ...(compareDigest ? { compareDigest } : {}),
            },
          ],
        },
      );
      check(data.metafieldsSet.userErrors, "Save bundle configuration");
    },

    async setStorefrontSummary(key, value) {
      const owners = await call<{
        currentAppInstallation: { id: string };
        shop: { id: string };
      }>(APP_INSTALLATION);
      const json = JSON.stringify(value);
      const data = await call<{ metafieldsSet: { userErrors: UserErrors } }>(
        METAFIELDS_SET,
        {
          metafields: [
            {
              ownerId: owners.currentAppInstallation.id,
              namespace: "pricing",
              key,
              type: "json",
              value: json,
            },
            {
              ownerId: owners.shop.id,
              namespace: CONFIG_NAMESPACE,
              key,
              type: "json",
              value: json,
            },
          ],
        },
      );
      check(data.metafieldsSet.userErrors, `Save storefront ${key}`);
    },

    async existingIds(ids) {
      const found = new Set<string>();
      for (let i = 0; i < ids.length; i += 250) {
        const d = await call<{ nodes: ({ id: string } | null)[] }>(
          NODES_EXIST,
          { ids: ids.slice(i, i + 250) },
        );
        for (const n of d.nodes) if (n) found.add(n.id);
      }
      return found;
    },

    async search(kind, query) {
      const q = query.trim()
        ? `title:*${query.trim().replace(/[*:"\\]/g, " ")}*`
        : null;
      if (kind === "products") {
        const d = await call<{
          products: {
            nodes: { id: string; title: string; totalVariants: number }[];
          };
        }>(SEARCH_PRODUCTS, { query: q });
        return d.products.nodes.map((p) => ({
          id: p.id,
          label: p.title,
          detail: `${p.totalVariants} variants`,
        }));
      }
      if (kind === "collections") {
        const d = await call<{
          collections: { nodes: { id: string; title: string }[] };
        }>(SEARCH_COLLECTIONS, {
          query: q,
        });
        return d.collections.nodes.map((c) => ({ id: c.id, label: c.title }));
      }
      const d = await call<{
        productVariants: {
          nodes: { id: string; displayName: string; price: string }[];
        };
      }>(SEARCH_VARIANTS, { query: query.trim() || null });
      return d.productVariants.nodes.map((v) => ({
        id: v.id,
        label: v.displayName,
        detail: v.price,
      }));
    },
  };
}

function retryAfter(response: Response): number | undefined {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? value * 1000 : undefined;
}

type CostExtension = {
  requestedQueryCost?: number;
  throttleStatus?: { currentlyAvailable: number; restoreRate: number };
};

/** Time until the bucket holds the request again. */
function refillMs(cost: CostExtension | undefined): number {
  const status = cost?.throttleStatus;
  if (!status) return 1000;
  const missing = Math.max(
    (cost?.requestedQueryCost ?? 10) - status.currentlyAvailable,
    1,
  );
  return Math.ceil((missing / Math.max(status.restoreRate, 0.001)) * 1000);
}

/**
 * The Shopify library throws instead of returning: GraphqlQueryError (body.errors.graphQLErrors)
 * for GraphQL errors, HttpResponseError (response.code) for non-2xx answers.
 */
export function classifyThrown(err: unknown): Error {
  if (err instanceof RetryableAdminError || err instanceof PermanentAdminError)
    return err;
  const e = err as {
    body?: {
      errors?: {
        graphQLErrors?: { message: string; extensions?: { code?: string } }[];
      };
      extensions?: { cost?: CostExtension };
    };
    response?: { code?: number; retryAfter?: string | number };
    message?: string;
  };
  const graphQLErrors = e?.body?.errors?.graphQLErrors;
  if (graphQLErrors?.length) {
    if (graphQLErrors.some((g) => g.extensions?.code === "THROTTLED")) {
      return new ThrottledAdminError(refillMs(e.body?.extensions?.cost));
    }
    // A query Shopify cannot run (unknown field, bad argument): retrying will not help.
    return new PermanentAdminError(
      graphQLErrors.map((g) => g.message).join("; "),
    );
  }
  const status = e?.response?.code;
  if (status === 429) {
    const seconds = Number(e.response?.retryAfter);
    return new ThrottledAdminError(
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000,
    );
  }
  if (status === 401 || status === 403)
    return new PermanentAdminError(`Admin API HTTP ${status}`);
  return new RetryableAdminError(
    err instanceof Error ? err.message : String(err),
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new RetryableAdminError(`Admin API timed out after ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
