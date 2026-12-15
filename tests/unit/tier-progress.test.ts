import { describe, expect, it } from "vitest";
import { tierProgress } from "../../extensions/tier-progress/src/progress.js";

const rule = {
  title: "Wholesale",
  eligibility: "B2B_ONLY",
  productIds: ["gid://shopify/Product/1001"],
  collectionIds: [],
  customerTags: [],
  tiers: [
    { minQuantity: 50, percentOff: 12.5 },
    { minQuantity: 10, percentOff: 5 },
  ],
};
const line = (quantity: number, productId = "gid://shopify/Product/1001") => ({
  quantity,
  productId,
});

describe("checkout tier progress", () => {
  it("shows the next tier and how many units are missing", () => {
    expect(tierProgress([rule], [line(30)], { isB2B: true })).toEqual({
      rule: "Wholesale",
      quantity: 30,
      reached: { minQuantity: 10, percentOff: 5 },
      next: { minQuantity: 50, percentOff: 12.5, missing: 20 },
    });
  });

  it("says when the best tier is reached", () => {
    expect(tierProgress([rule], [line(60)], { isB2B: true })?.next).toBeNull();
  });

  it("hides B2B prices from retail buyers and ignores other products", () => {
    expect(tierProgress([rule], [line(30)], { isB2B: false })).toBeNull();
    expect(
      tierProgress([rule], [line(30, "gid://shopify/Product/9")], {
        isB2B: true,
      }),
    ).toBeNull();
  });

  it("skips rules it cannot evaluate in checkout", () => {
    expect(
      tierProgress(
        [{ ...rule, collectionIds: ["gid://shopify/Collection/501"] }],
        [line(30)],
        { isB2B: true },
      ),
    ).toBeNull();
    expect(
      tierProgress([{ ...rule, eligibility: "TAGGED_CUSTOMERS" }], [line(30)], {
        isB2B: true,
      }),
    ).toBeNull();
  });
});
