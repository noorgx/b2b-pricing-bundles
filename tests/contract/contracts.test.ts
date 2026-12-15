import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { buildSchema, parse, validate } from "graphql";
import { describe, expect, it } from "vitest";
import { ALL_DOCUMENTS } from "../../app/server/admin/documents";
import { toBundleConfiguration } from "../../app/domain/bundle";
import { toFunctionConfiguration } from "../../app/domain/pricing-rule";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("Admin GraphQL documents", () => {
  const admin = buildSchema(read("contracts/shopify/admin-2026-10.graphql"));
  it.each(Object.entries(ALL_DOCUMENTS))(
    "%s is valid against Admin API 2026-10",
    (_, doc) => {
      expect(validate(admin, parse(doc)).map((e) => e.message)).toEqual([]);
    },
  );
});

describe("Function input queries", () => {
  it.each([
    ["tier-discount", "src/cart_lines_discounts_generate_run.graphql"],
    ["bundle-transform", "src/cart_transform_run.graphql"],
  ])("%s query is valid against its function schema", (fn, query) => {
    const schema = buildSchema(read(`extensions/${fn}/schema.graphql`));
    expect(
      validate(schema, parse(read(`extensions/${fn}/${query}`))).map(
        (e) => e.message,
      ),
    ).toEqual([]);
  });
});

describe("Configuration contracts", () => {
  const ajv = new Ajv2020({ allErrors: true });
  const tier = ajv.compile(
    JSON.parse(read("contracts/function-configuration.schema.json")),
  );
  const bundle = ajv.compile(
    JSON.parse(read("contracts/bundle-configuration.schema.json")),
  );

  it("the app writes a tier configuration the contract accepts", () => {
    const config = toFunctionConfiguration({
      title: "Wholesale",
      eligibility: "TAGGED_CUSTOMERS",
      customerTags: ["wholesale"],
      targets: [
        {
          kind: "PRODUCT",
          gid: "gid://shopify/Product/1001",
          label: "House Espresso Blend",
        },
        {
          kind: "COLLECTION",
          gid: "gid://shopify/Collection/501",
          label: "Coffee",
        },
      ],
      tiers: [{ minQuantity: 10, percentOff: 5 }],
    });
    expect(tier(config), JSON.stringify(tier.errors)).toBe(true);
  });

  it("the app writes a bundle configuration the contract accepts", () => {
    const config = toBundleConfiguration([
      {
        title: "Espresso Starter Kit",
        parentVariantId: "gid://shopify/ProductVariant/10120",
        percentOff: 10,
        components: [
          {
            variantId: "gid://shopify/ProductVariant/10070",
            label: "Tamper",
            quantity: 1,
          },
        ],
      },
    ]);
    expect(bundle(config), JSON.stringify(bundle.errors)).toBe(true);
  });

  it("the contract rejects what the functions cannot read", () => {
    expect(tier({ title: "x", eligibility: "VIP", tiers: [] })).toBe(false);
    expect(
      bundle({
        bundles: [
          {
            parentVariantId: "gid://shopify/Product/1",
            title: "x",
            percentOff: 5,
            components: [],
          },
        ],
      }),
    ).toBe(false);
  });

  const fixtures = (fn: string) =>
    readdirSync(join(root, "extensions", fn, "fixtures"))
      .filter((f) => f.endsWith(".input.json"))
      .map(
        (f) => [f, JSON.parse(read(`extensions/${fn}/fixtures/${f}`))] as const,
      );

  it.each(
    fixtures("tier-discount").filter(([, i]) => i.discount.configuration),
  )("tier fixture %s uses a contract-valid configuration", (_, input) => {
    expect(
      tier(input.discount.configuration.jsonValue),
      JSON.stringify(tier.errors),
    ).toBe(true);
  });

  it.each(
    fixtures("bundle-transform").filter(
      ([, i]) => i.cartTransform.configuration,
    ),
  )("bundle fixture %s uses a contract-valid configuration", (_, input) => {
    expect(
      bundle(input.cartTransform.configuration.jsonValue),
      JSON.stringify(bundle.errors),
    ).toBe(true);
  });
});
