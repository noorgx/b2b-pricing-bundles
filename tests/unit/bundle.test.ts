import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVE_BUNDLES,
  toBundleConfiguration,
  validateBundle,
  type BundleInput,
} from "../../app/domain/bundle";

const kit: BundleInput = {
  title: "Espresso starter kit",
  parentVariantId: "gid://shopify/ProductVariant/900",
  percentOff: 10,
  components: [
    {
      variantId: "gid://shopify/ProductVariant/101",
      label: "Beans 250 g",
      quantity: 2,
    },
    {
      variantId: "gid://shopify/ProductVariant/102",
      label: "Tamper",
      quantity: 1,
    },
  ],
};

describe("validateBundle", () => {
  it("accepts a valid bundle", () => {
    expect(validateBundle(kit)).toEqual({});
  });

  it("rejects a bundle that contains itself", () => {
    const errors = validateBundle({
      ...kit,
      components: [
        { variantId: kit.parentVariantId, label: "self", quantity: 1 },
      ],
    });
    expect(errors["components.0.variantId"]).toMatch(/itself/);
  });

  it("rejects duplicates and bad quantities", () => {
    const errors = validateBundle({
      ...kit,
      components: [
        {
          variantId: "gid://shopify/ProductVariant/101",
          label: "a",
          quantity: 0,
        },
        {
          variantId: "gid://shopify/ProductVariant/101",
          label: "a",
          quantity: 2001,
        },
      ],
    });
    expect(errors["components.0.quantity"]).toBeDefined();
    expect(errors["components.1.variantId"]).toMatch(/twice/);
    expect(errors["components.1.quantity"]).toBeDefined();
  });
});

describe("toBundleConfiguration", () => {
  it("is sorted so the same bundles always give the same metafield value", () => {
    const other = {
      ...kit,
      parentVariantId: "gid://shopify/ProductVariant/100",
      title: " Mini kit ",
    };
    const config = toBundleConfiguration([kit, other]);
    expect(config.bundles.map((b) => b.parentVariantId)).toEqual([
      "gid://shopify/ProductVariant/100",
      "gid://shopify/ProductVariant/900",
    ]);
    expect(config.bundles[0].title).toBe("Mini kit");
    expect(config.bundles[1].components[0]).toEqual({
      variantId: "gid://shopify/ProductVariant/101",
      quantity: 2,
    });
  });

  it("refuses more bundles than the function input can hold", () => {
    expect(() =>
      toBundleConfiguration(
        Array.from({ length: MAX_ACTIVE_BUNDLES + 1 }, () => kit),
      ),
    ).toThrow();
  });
});
