import { describe, expect, it } from "vitest";
import {
  previewPercentOff,
  toFunctionConfiguration,
  validateRule,
  type PricingRuleInput,
} from "../../app/domain/pricing-rule";

const base: PricingRuleInput = {
  title: "Wholesale cafes",
  eligibility: "B2B_ONLY",
  customerTags: [],
  targets: [
    {
      kind: "PRODUCT",
      gid: "gid://shopify/Product/1",
      label: "House blend 1 kg",
    },
    {
      kind: "COLLECTION",
      gid: "gid://shopify/Collection/7",
      label: "Espresso",
    },
  ],
  tiers: [
    { minQuantity: 50, percentOff: 12.5 },
    { minQuantity: 10, percentOff: 5 },
  ],
};

describe("validateRule", () => {
  it("accepts a valid rule", () => {
    expect(validateRule(base)).toEqual({});
  });

  it("needs a title and tiers", () => {
    const errors = validateRule({ ...base, title: "  ", tiers: [] });
    expect(errors.title).toBeDefined();
    expect(errors.tiers).toBeDefined();
  });

  it("needs tags for a tagged rule", () => {
    expect(
      validateRule({ ...base, eligibility: "TAGGED_CUSTOMERS" }).customerTags,
    ).toBeDefined();
    expect(
      validateRule({
        ...base,
        eligibility: "TAGGED_CUSTOMERS",
        customerTags: [" vip "],
      }),
    ).toEqual({});
  });

  it("rejects duplicate start quantities", () => {
    const errors = validateRule({
      ...base,
      tiers: [
        { minQuantity: 10, percentOff: 5 },
        { minQuantity: 10, percentOff: 8 },
      ],
    });
    expect(errors["tiers.1.minQuantity"]).toMatch(/same quantity/);
  });

  it("rejects a bigger tier with a smaller discount", () => {
    const errors = validateRule({
      ...base,
      tiers: [
        { minQuantity: 10, percentOff: 10 },
        { minQuantity: 50, percentOff: 5 },
      ],
    });
    expect(errors.tiers).toMatch(/bigger discount/);
  });

  it.each([0, -1, 100.5, 3.333])("rejects percent %s", (percentOff) => {
    expect(
      validateRule({ ...base, tiers: [{ minQuantity: 1, percentOff }] })[
        "tiers.0.percentOff"
      ],
    ).toBeDefined();
  });

  it("rejects ids that are not Shopify product or collection ids", () => {
    const errors = validateRule({
      ...base,
      targets: [
        { kind: "PRODUCT", gid: "gid://shopify/Collection/7", label: "x" },
      ],
    });
    expect(errors.targets).toBeDefined();
  });
});

describe("toFunctionConfiguration", () => {
  it("splits targets, sorts tiers and drops tags unless the rule uses them", () => {
    expect(toFunctionConfiguration({ ...base, customerTags: ["vip"] })).toEqual(
      {
        title: "Wholesale cafes",
        eligibility: "B2B_ONLY",
        productIds: ["gid://shopify/Product/1"],
        collectionIds: ["gid://shopify/Collection/7"],
        customerTags: [],
        tiers: [
          { minQuantity: 10, percentOff: 5 },
          { minQuantity: 50, percentOff: 12.5 },
        ],
      },
    );
  });

  it("normalizes tags for tagged rules", () => {
    const config = toFunctionConfiguration({
      ...base,
      eligibility: "TAGGED_CUSTOMERS",
      customerTags: ["vip", " wholesale ", "vip", ""],
    });
    expect(config.customerTags).toEqual(["vip", "wholesale"]);
  });
});

describe("previewPercentOff", () => {
  it.each([
    [9, 0],
    [10, 5],
    [49, 5],
    [50, 12.5],
    [5000, 12.5],
  ])("%s units -> %s%%", (qty, pct) => {
    expect(previewPercentOff(base.tiers, qty)).toBe(pct);
  });
});
