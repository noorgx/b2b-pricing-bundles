// Stateful Shopify Admin API simulator for local runs, e2e and load tests.
// Executes every request with graphql-js against the real Admin schema
// (contracts/shopify/admin-2026-10.graphql), so a query the app sends either
// validates against Shopify's types or fails here first.
//
// Also: the leaky-bucket cost limit (THROTTLED), fault injection, billing
// confirmation, and signed webhook delivery to the app.
import { createHmac, createHash, randomUUID } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { buildSchema, graphql, GraphQLError } from "graphql";
import { seed } from "./seed.mjs";

const VERSION = process.env.API_VERSION ?? "2026-10";
const SHOP = process.env.SHOP ?? "demo-b2b.myshopify.com";
const ACCESS_TOKEN = process.env.SIM_ACCESS_TOKEN ?? "shpat_sim_local_only";
const API_SECRET =
  process.env.SHOPIFY_API_SECRET ?? "sim_api_secret_local_only";
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
const HTTP_PORT = Number(process.env.PORT ?? 4400);
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? 0);
const API_KEY = process.env.SHOPIFY_API_KEY ?? "sim_api_key_local_only";
const SCOPES =
  process.env.SCOPES ?? "read_products,write_discounts,write_cart_transforms";
const SHOP_HANDLE = SHOP.replace(".myshopify.com", "");
const HOST_PARAM = Buffer.from(`admin.shopify.com/store/${SHOP_HANDLE}`)
  .toString("base64")
  .replace(/=+$/, "");
const FUNCTION_HANDLES = {
  discount: ["tier-discount"],
  cartTransform: ["bundle-transform"],
};

const schemaPath = new URL(
  `../contracts/shopify/admin-${VERSION}.graphql`,
  import.meta.url,
);
const schema = buildSchema(readFileSync(schemaPath, "utf8"));

// ---------- state ----------
let state;
function reset() {
  state = {
    ...seed(),
    discounts: new Map(),
    metafields: new Map(), // `${ownerId}|${namespace}|${key}` -> metafield
    cartTransforms: [],
    subscriptions: [],
    requests: 0,
    throttled: 0,
    faults: { rate: 0, mode: "502" },
    bucket: { available: 1000, max: 1000, restoreRate: 50, at: Date.now() },
  };
}
reset();

const now = () => new Date().toISOString();
const gid = (type) =>
  `gid://shopify/${type}/${Math.floor(Math.random() * 9e12) + 1e12}`;

function connection(items, { first = 50, after } = {}) {
  const start = after ? Number(Buffer.from(after, "base64").toString()) + 1 : 0;
  const slice = items.slice(start, start + Math.min(first ?? 50, 250));
  const edges = slice.map((node, i) => ({
    node,
    cursor: Buffer.from(String(start + i)).toString("base64"),
  }));
  return {
    edges,
    nodes: slice,
    pageInfo: {
      hasNextPage: start + slice.length < items.length,
      hasPreviousPage: start > 0,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  };
}

// Shopify search syntax subset: free text and title:..., wildcards ignored.
function matches(title, query) {
  if (!query) return true;
  const term = query
    .replace(/title:/gi, "")
    .replace(/[*"']/g, "")
    .trim()
    .toLowerCase();
  return !term || title.toLowerCase().includes(term);
}

function metafieldObject(mf) {
  return { __typename: "Metafield", ...mf, jsonValue: safeJson(mf.value) };
}
const safeJson = (v) => {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

function metafieldsOf(ownerId) {
  return [...state.metafields.values()]
    .filter((m) => m.ownerId === ownerId)
    .map(metafieldObject);
}

function withMetafields(obj) {
  return {
    ...obj,
    metafield: ({ namespace, key }) => {
      const mf = state.metafields.get(`${obj.id}|${namespace}|${key}`);
      return mf ? metafieldObject(mf) : null;
    },
    metafields: (args) => connection(metafieldsOf(obj.id), args),
  };
}

function variantObject(v) {
  const product = state.products.find((p) => p.id === v.productId);
  return withMetafields({
    __typename: "ProductVariant",
    ...v,
    displayName: `${product.title} - ${v.title}`,
    product: () => productObject(product),
  });
}

function productObject(p) {
  return withMetafields({
    __typename: "Product",
    ...p,
    featuredMedia: null,
    variants: (args) =>
      connection(
        state.variants.filter((v) => v.productId === p.id).map(variantObject),
        args,
      ),
  });
}

function collectionObject(c) {
  return {
    __typename: "Collection",
    ...c,
    productsCount: { count: c.productIds.length, precision: "EXACT" },
    products: (args) =>
      connection(
        c.productIds.map((id) =>
          productObject(state.products.find((p) => p.id === id)),
        ),
        args,
      ),
  };
}

function discountObject(d) {
  return {
    __typename: "DiscountAutomaticApp",
    ...d,
    discountClass: d.discountClasses[0],
    appDiscountType: {
      functionId: d.functionHandle,
      title: d.functionHandle,
      appKey: "sim",
    },
  };
}

function subscriptionObject(s) {
  return {
    __typename: "AppSubscription",
    ...s,
    lineItems: s.lineItems.map((li, i) => ({
      id: `${s.id}/line/${i}`,
      plan: {
        pricingDetails: {
          __typename: "AppRecurringPricing",
          interval:
            li.plan.appRecurringPricingDetails.interval ?? "EVERY_30_DAYS",
          price: li.plan.appRecurringPricingDetails.price,
          discount: null,
          planHandle: null,
        },
      },
    })),
  };
}

const userError = (field, message, code) => ({ field, message, code });

// ---------- resolvers ----------
function validateDiscountInput(input) {
  const errors = [];
  if (
    input.functionHandle &&
    !FUNCTION_HANDLES.discount.includes(input.functionHandle)
  ) {
    errors.push(
      userError(
        ["automaticAppDiscount", "functionHandle"],
        "Function not found.",
        "INVALID",
      ),
    );
  }
  if (input.title !== undefined && !input.title?.trim()) {
    errors.push(
      userError(
        ["automaticAppDiscount", "title"],
        "Title can't be blank",
        "BLANK",
      ),
    );
  }
  for (const mf of input.metafields ?? []) {
    if (mf.type === "json" && typeof safeJson(mf.value) === "string") {
      errors.push(
        userError(
          ["automaticAppDiscount", "metafields"],
          "Value must be valid JSON",
          "INVALID",
        ),
      );
    }
  }
  return errors;
}

function writeMetafield(ownerId, { namespace, key, type, value }) {
  const ns = namespace ?? "$app";
  const mapKey = `${ownerId}|${ns}|${key}`;
  const existing = state.metafields.get(mapKey);
  const mf = {
    id: existing?.id ?? gid("Metafield"),
    ownerId,
    namespace: ns,
    key,
    type: type ?? existing?.type ?? "json",
    value,
    compareDigest: createHash("sha256").update(value).digest("hex"),
    sizeInBytes: Buffer.byteLength(value),
    createdAt: existing?.createdAt ?? now(),
    updatedAt: now(),
  };
  state.metafields.set(mapKey, mf);
  return mf;
}

const root = {
  shop: () => ({
    id: "gid://shopify/Shop/1",
    name: "Demo B2B Coffee Supply",
    myshopifyDomain: SHOP,
    currencyCode: "USD",
    email: "owner@example.test",
    plan: {
      displayName: "Development",
      partnerDevelopment: true,
      shopifyPlus: false,
    },
  }),
  products: ({ first, after, query }) =>
    connection(
      state.products.filter((p) => matches(p.title, query)).map(productObject),
      { first, after },
    ),
  product: ({ id }) => {
    const p = state.products.find((x) => x.id === id);
    return p ? productObject(p) : null;
  },
  productVariants: ({ first, after, query }) =>
    connection(
      state.variants
        .map(variantObject)
        .filter((v) => matches(v.displayName, query)),
      { first, after },
    ),
  collections: ({ first, after, query }) =>
    connection(
      state.collections
        .filter((c) => matches(c.title, query))
        .map(collectionObject),
      { first, after },
    ),
  nodes: ({ ids }) =>
    ids.map((id) => {
      const p = state.products.find((x) => x.id === id);
      if (p) return productObject(p);
      const v = state.variants.find((x) => x.id === id);
      if (v) return variantObject(v);
      const c = state.collections.find((x) => x.id === id);
      return c ? collectionObject(c) : null;
    }),
  cartTransforms: (args) =>
    connection(
      state.cartTransforms.map((ct) =>
        withMetafields({ __typename: "CartTransform", ...ct }),
      ),
      args,
    ),
  automaticDiscountNode: ({ id }) => {
    const d = state.discounts.get(id);
    return d
      ? withMetafields({
          __typename: "DiscountAutomaticNode",
          id,
          automaticDiscount: discountObject(d),
        })
      : null;
  },
  currentAppInstallation: () => ({
    id: "gid://shopify/AppInstallation/1",
    activeSubscriptions: state.subscriptions
      .filter((s) => s.status === "ACTIVE")
      .map(subscriptionObject),
    oneTimePurchases: (args) => connection([], args),
  }),

  discountAutomaticAppCreate: ({ automaticAppDiscount: input }) => {
    const userErrors = validateDiscountInput(input);
    if (!input.functionHandle) {
      userErrors.push(
        userError(
          ["automaticAppDiscount", "functionHandle"],
          "Function handle is required",
          "BLANK",
        ),
      );
    }
    if (userErrors.length) return { automaticAppDiscount: null, userErrors };
    const id = gid("DiscountAutomaticNode");
    const d = {
      discountId: id,
      title: input.title,
      functionHandle: input.functionHandle,
      discountClasses: input.discountClasses ?? ["PRODUCT"],
      combinesWith: {
        orderDiscounts: false,
        productDiscounts: false,
        shippingDiscounts: false,
        ...input.combinesWith,
      },
      startsAt: input.startsAt ?? now(),
      endsAt: input.endsAt ?? null,
      status: "ACTIVE",
      tags: input.tags ?? [],
      createdAt: now(),
      updatedAt: now(),
    };
    state.discounts.set(id, d);
    for (const mf of input.metafields ?? []) writeMetafield(id, mf);
    return { automaticAppDiscount: discountObject(d), userErrors: [] };
  },
  discountAutomaticAppUpdate: ({ id, automaticAppDiscount: input }) => {
    const d = state.discounts.get(id);
    if (!d)
      return {
        automaticAppDiscount: null,
        userErrors: [userError(["id"], "Discount does not exist", "INVALID")],
      };
    const userErrors = validateDiscountInput(input);
    if (userErrors.length) return { automaticAppDiscount: null, userErrors };
    Object.assign(d, {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.discountClasses && { discountClasses: input.discountClasses }),
      ...(input.combinesWith && {
        combinesWith: { ...d.combinesWith, ...input.combinesWith },
      }),
      updatedAt: now(),
    });
    for (const mf of input.metafields ?? []) writeMetafield(id, mf);
    return { automaticAppDiscount: discountObject(d), userErrors: [] };
  },
  discountAutomaticDelete: ({ id }) => {
    if (!state.discounts.delete(id)) {
      return {
        deletedAutomaticDiscountId: null,
        userErrors: [userError(["id"], "Discount does not exist", "INVALID")],
      };
    }
    for (const k of state.metafields.keys())
      if (k.startsWith(`${id}|`)) state.metafields.delete(k);
    return { deletedAutomaticDiscountId: id, userErrors: [] };
  },
  discountAutomaticActivate: ({ id }) => setDiscountStatus(id, "ACTIVE"),
  discountAutomaticDeactivate: ({ id }) => setDiscountStatus(id, "EXPIRED"),

  metafieldsSet: ({ metafields }) => {
    const userErrors = [];
    metafields.forEach((mf, i) => {
      const owned =
        ["gid://shopify/AppInstallation/1", "gid://shopify/Shop/1"].includes(
          mf.ownerId,
        ) ||
        state.discounts.has(mf.ownerId) ||
        state.cartTransforms.some((c) => c.id === mf.ownerId) ||
        state.products.some((p) => p.id === mf.ownerId) ||
        state.variants.some((v) => v.id === mf.ownerId);
      if (!owned)
        userErrors.push(
          userError(
            ["metafields", String(i), "ownerId"],
            "Owner does not exist",
            "INVALID_VALUE",
          ),
        );
      const existing = state.metafields.get(
        `${mf.ownerId}|${mf.namespace ?? "$app"}|${mf.key}`,
      );
      if (
        mf.compareDigest !== undefined &&
        mf.compareDigest !== null &&
        existing?.compareDigest !== mf.compareDigest
      ) {
        userErrors.push(
          userError(
            ["metafields", String(i)],
            "The resource has been updated since it was loaded",
            "STALE_OBJECT",
          ),
        );
      }
      if (mf.type === "json" && typeof safeJson(mf.value) === "string") {
        userErrors.push(
          userError(
            ["metafields", String(i), "value"],
            "Value must be valid JSON",
            "INVALID_VALUE",
          ),
        );
      }
    });
    // All or nothing, like Shopify
    if (userErrors.length) return { metafields: null, userErrors };
    return {
      metafields: metafields.map((mf) =>
        metafieldObject(writeMetafield(mf.ownerId, mf)),
      ),
      userErrors: [],
    };
  },

  cartTransformCreate: ({ functionHandle, blockOnFailure, metafields }) => {
    if (!FUNCTION_HANDLES.cartTransform.includes(functionHandle)) {
      return {
        cartTransform: null,
        userErrors: [
          userError(
            ["functionHandle"],
            "Function not found.",
            "FUNCTION_NOT_FOUND",
          ),
        ],
      };
    }
    if (state.cartTransforms.length) {
      return {
        cartTransform: null,
        userErrors: [
          userError(
            ["functionHandle"],
            "Could not enable cart transform because it is already registered",
            "FUNCTION_ALREADY_REGISTERED",
          ),
        ],
      };
    }
    const ct = {
      id: gid("CartTransform"),
      functionId: functionHandle,
      blockOnFailure: !!blockOnFailure,
      createdAt: now(),
    };
    state.cartTransforms.push(ct);
    for (const mf of metafields ?? []) writeMetafield(ct.id, mf);
    return {
      cartTransform: withMetafields({ __typename: "CartTransform", ...ct }),
      userErrors: [],
    };
  },

  appSubscriptionCreate: ({ name, lineItems, test, trialDays, returnUrl }) => {
    const s = {
      id: gid("AppSubscription"),
      name,
      lineItems,
      test: !!test,
      trialDays: trialDays ?? 0,
      returnUrl,
      status: "PENDING",
      createdAt: now(),
      currentPeriodEnd: null,
    };
    state.subscriptions.push(s);
    const confirmationUrl = `${process.env.SIM_PUBLIC_URL ?? `http://localhost:${HTTP_PORT}`}/_sim/billing/confirm?id=${encodeURIComponent(s.id)}`;
    return {
      appSubscription: subscriptionObject(s),
      confirmationUrl,
      userErrors: [],
    };
  },
  appSubscriptionCancel: ({ id }) => {
    const s = state.subscriptions.find((x) => x.id === id);
    if (s) s.status = "CANCELLED";
    return {
      appSubscription: s ? subscriptionObject(s) : null,
      userErrors: s ? [] : [userError(["id"], "Not found")],
    };
  },
};

function setDiscountStatus(id, status) {
  const d = state.discounts.get(id);
  if (!d)
    return {
      automaticDiscountNode: null,
      userErrors: [userError(["id"], "Discount does not exist", "INVALID")],
    };
  d.status = status;
  return {
    automaticDiscountNode: {
      __typename: "DiscountAutomaticNode",
      id,
      automaticDiscount: discountObject(d),
    },
    userErrors: [],
  };
}

// Resolve functions on objects (graphql-js calls them with args); top-level via rootValue.
const fieldResolver = (source, args, ctx, info) => {
  const value = source?.[info.fieldName];
  return typeof value === "function" ? value(args, ctx, info) : value;
};

// ---------- cost limit ----------
function cost(query) {
  const isMutation = /^\s*(#[^\n]*\n\s*)*mutation\b/m.test(
    query.replace(/fragment[\s\S]*?\}\s*\}/g, ""),
  );
  return isMutation ? 10 : 2;
}

function takeFromBucket(points) {
  const b = state.bucket;
  const t = Date.now();
  b.available = Math.min(
    b.max,
    b.available + ((t - b.at) / 1000) * b.restoreRate,
  );
  b.at = t;
  if (b.available < points) return false;
  b.available -= points;
  return true;
}

// ---------- admin frame emulation ----------
// What the Shopify admin does for an embedded app: sign session tokens (HS256 with the
// app secret), open the app with id_token, exchange tokens, return from billing.
const b64url = (v) =>
  Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString(
    "base64url",
  );
function sessionToken(userId = 1) {
  const t = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const body = b64url({
    iss: `https://${SHOP}/admin`,
    dest: `https://${SHOP}`,
    aud: API_KEY,
    sub: String(userId),
    exp: t + 60,
    nbf: t - 5,
    iat: t,
    jti: randomUUID(),
    sid: randomUUID(),
  });
  const sig = createHmac("sha256", API_SECRET)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

function appUrl(path = "/app") {
  const u = new URL(path, APP_URL);
  u.searchParams.set("embedded", "1");
  u.searchParams.set("shop", SHOP);
  u.searchParams.set("host", HOST_PARAM);
  u.searchParams.set("id_token", sessionToken());
  return u.toString();
}

// ---------- http ----------
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};

async function deliverWebhook(topic, payload) {
  const body = JSON.stringify(payload);
  const hmac = createHmac("sha256", API_SECRET).update(body).digest("base64");
  const path = `/webhooks/${topic}`;
  const eventId = randomUUID();
  const webhookId = randomUUID();
  const res = await fetch(`${process.env.APP_INTERNAL_URL ?? APP_URL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shopify-topic": topic,
      "x-shopify-hmac-sha256": hmac,
      "x-shopify-shop-domain": SHOP,
      "x-shopify-api-version": VERSION,
      "x-shopify-webhook-id": webhookId,
      "x-shopify-event-id": eventId,
      "x-shopify-triggered-at": now(),
    },
    body,
  });
  return { status: res.status, webhookId, eventId, body: payload };
}

async function handle(req, res) {
  const url = new URL(req.url, "http://sim");

  if (url.pathname === "/health") return json(res, 200, { ok: true });

  const gql = url.pathname.match(/^\/admin\/api\/([\w-]+)\/graphql\.json$/);
  if (gql && req.method === "POST") {
    state.requests++;
    if (req.headers["x-shopify-access-token"] !== ACCESS_TOKEN) {
      return json(res, 401, {
        errors:
          "[API] Invalid API key or access token (unrecognized login or wrong password)",
      });
    }
    if (state.faults.rate && Math.random() < state.faults.rate) {
      if (state.faults.mode === "timeout") return; // never answer: the client timeout must fire
      return json(res, 502, { errors: "Bad Gateway" });
    }
    const { query, variables, operationName } = JSON.parse(
      (await readBody(req)) || "{}",
    );
    const points = cost(query ?? "");
    const b = state.bucket;
    if (!takeFromBucket(points)) {
      state.throttled++;
      return json(res, 200, {
        errors: [
          {
            message: "Throttled",
            extensions: {
              code: "THROTTLED",
              documentation: "https://shopify.dev/api/usage/rate-limits",
            },
          },
        ],
        extensions: {
          cost: {
            requestedQueryCost: points,
            actualQueryCost: null,
            throttleStatus: {
              maximumAvailable: b.max,
              currentlyAvailable: Math.floor(b.available),
              restoreRate: b.restoreRate,
            },
          },
        },
      });
    }
    const result = await graphql({
      schema,
      source: query,
      rootValue: root,
      variableValues: variables,
      operationName,
      fieldResolver,
    });
    if (result.errors)
      result.errors = result.errors.map((e) =>
        e instanceof GraphQLError ? e.toJSON() : e,
      );
    result.extensions = {
      cost: {
        requestedQueryCost: points,
        actualQueryCost: points,
        throttleStatus: {
          maximumAvailable: b.max,
          currentlyAvailable: Math.floor(b.available),
          restoreRate: b.restoreRate,
        },
      },
    };
    return json(res, 200, result, { "x-shopify-api-version": gql[1] });
  }

  // Token exchange: the app trades a session token for an offline access token.
  if (url.pathname === "/admin/oauth/access_token" && req.method === "POST") {
    const raw = await readBody(req);
    const body = req.headers["content-type"]?.includes("json")
      ? JSON.parse(raw)
      : Object.fromEntries(new URLSearchParams(raw));
    if (body.client_id !== API_KEY || body.client_secret !== API_SECRET)
      return json(res, 400, { error: "invalid_client" });
    const [h, p, sig] = String(
      body.subject_token ?? body.refresh_token ?? "",
    ).split(".");
    if (
      body.subject_token &&
      createHmac("sha256", API_SECRET)
        .update(`${h}.${p}`)
        .digest("base64url") !== sig
    ) {
      return json(res, 400, { error: "invalid_subject_token" });
    }
    return json(res, 200, {
      access_token: ACCESS_TOKEN,
      scope: SCOPES,
      expires_in: 3600,
      refresh_token: sessionToken(),
      refresh_token_expires_in: 30 * 86400,
    });
  }

  // Opens the app the way the admin iframe does (signed id_token in the URL).
  if (url.pathname === "/_sim/admin/open") {
    res.writeHead(302, {
      location: appUrl(url.searchParams.get("path") ?? "/app"),
    });
    return res.end();
  }
  // App Bridge's idToken(): a fresh session token for the app's fetch requests.
  if (url.pathname === "/_sim/session-token") {
    res.writeHead(200, {
      "content-type": "text/plain",
      "access-control-allow-origin": "*",
    });
    return res.end(sessionToken());
  }

  // Merchant approves the charge, Shopify sends them back into the app.
  if (url.pathname === "/_sim/billing/confirm") {
    const s = state.subscriptions.find(
      (x) => x.id === url.searchParams.get("id"),
    );
    if (!s) return json(res, 404, { error: "unknown subscription" });
    s.status = "ACTIVE";
    s.currentPeriodEnd = new Date(Date.now() + 30 * 864e5).toISOString();
    // The real returnUrl is the app inside admin.shopify.com; here the app is opened directly.
    res.writeHead(302, { location: appUrl("/app") });
    await deliverWebhook("app_subscriptions/update", {
      app_subscription: {
        admin_graphql_api_id: s.id,
        name: s.name,
        status: "ACTIVE",
        admin_graphql_api_shop_id: "gid://shopify/Shop/1",
      },
    }).catch(() => undefined);
    return res.end();
  }

  // ----- test controls -----
  if (url.pathname === "/_sim/state") {
    return json(res, 200, {
      requests: state.requests,
      throttled: state.throttled,
      discounts: [...state.discounts.values()],
      metafields: [...state.metafields.values()],
      cartTransforms: state.cartTransforms,
      subscriptions: state.subscriptions,
    });
  }
  if (url.pathname === "/_sim/reset" && req.method === "POST") {
    reset();
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/_sim/faults" && req.method === "POST") {
    state.faults = {
      rate: 0,
      mode: "502",
      ...JSON.parse((await readBody(req)) || "{}"),
    };
    return json(res, 200, state.faults);
  }
  if (url.pathname === "/_sim/bucket" && req.method === "POST") {
    Object.assign(state.bucket, JSON.parse((await readBody(req)) || "{}"), {
      at: Date.now(),
    });
    return json(res, 200, state.bucket);
  }
  if (url.pathname === "/_sim/products/delete" && req.method === "POST") {
    // Removes a product the way a merchant would, then sends products/delete.
    const { id } = JSON.parse(await readBody(req));
    const p = state.products.find((x) => x.id === id);
    if (!p) return json(res, 404, { error: "unknown product" });
    state.products = state.products.filter((x) => x.id !== id);
    state.variants = state.variants.filter((v) => v.productId !== id);
    return json(
      res,
      200,
      await deliverWebhook("products/delete", {
        id: Number(id.split("/").pop()),
      }),
    );
  }
  if (url.pathname === "/_sim/webhooks" && req.method === "POST") {
    const { topic, payload } = JSON.parse(await readBody(req));
    return json(res, 200, await deliverWebhook(topic, payload));
  }
  return json(res, 404, { error: "not found" });
}

const onRequest = (req, res) =>
  handle(req, res).catch((err) => {
    console.error(err);
    json(res, 500, { errors: String(err?.message ?? err) });
  });

http
  .createServer(onRequest)
  .listen(HTTP_PORT, () =>
    console.log(`admin sim http on :${HTTP_PORT} (${VERSION}, ${SHOP})`),
  );

if (HTTPS_PORT) {
  // The app reaches https://demo-b2b.myshopify.com through a network alias; the
  // certificate is created at image build and shared with the app as a CA file.
  const certDir = process.env.CERT_DIR ?? "/certs";
  const key = readFileSync(process.env.TLS_KEY ?? "/sim-tls/sim.key");
  const cert = readFileSync(process.env.TLS_CERT ?? "/sim-tls/sim.crt");
  if (!existsSync(certDir)) mkdirSync(certDir, { recursive: true });
  copyFileSync(
    process.env.TLS_CERT ?? "/sim-tls/sim.crt",
    `${certDir}/sim.crt`,
  );
  https
    .createServer({ key, cert }, onRequest)
    .listen(HTTPS_PORT, () => console.log(`admin sim https on :${HTTPS_PORT}`));
}
