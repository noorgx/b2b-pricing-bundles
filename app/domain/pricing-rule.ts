// Pricing rule domain: validation and the mapping to the Function's configuration.
// No framework, database or Shopify imports here.

export type Eligibility = "B2B_ONLY" | "TAGGED_CUSTOMERS" | "EVERYONE";

export interface TierInput {
  minQuantity: number;
  percentOff: number;
}

export interface TargetInput {
  kind: "PRODUCT" | "COLLECTION";
  gid: string;
  label: string;
}

export interface PricingRuleInput {
  title: string;
  eligibility: Eligibility;
  customerTags: string[];
  targets: TargetInput[];
  tiers: TierInput[];
}

/** Matches contracts/function-configuration.schema.json */
export interface FunctionConfiguration {
  title: string;
  eligibility: Eligibility;
  productIds: string[];
  collectionIds: string[];
  customerTags: string[];
  tiers: TierInput[];
}

export type FieldErrors = Partial<Record<string, string>>;

const ELIGIBILITY: Eligibility[] = ["B2B_ONLY", "TAGGED_CUSTOMERS", "EVERYONE"];
const PRODUCT_GID = /^gid:\/\/shopify\/Product\/\d+$/;
const COLLECTION_GID = /^gid:\/\/shopify\/Collection\/\d+$/;

export function validateRule(input: PricingRuleInput): FieldErrors {
  const errors: FieldErrors = {};
  const title = input.title.trim();
  if (!title) errors.title = "Title is required";
  else if (title.length > 80)
    errors.title = "Title must be 80 characters or less";

  if (!ELIGIBILITY.includes(input.eligibility))
    errors.eligibility = "Choose who gets the price";

  const tags = normalizeTags(input.customerTags);
  if (input.eligibility === "TAGGED_CUSTOMERS" && tags.length === 0) {
    errors.customerTags = "Add at least one customer tag";
  }
  if (tags.length > 25) errors.customerTags = "At most 25 tags";
  if (tags.some((t) => t.length > 40))
    errors.customerTags = "Tags must be 40 characters or less";

  const products = input.targets.filter((t) => t.kind === "PRODUCT");
  const collections = input.targets.filter((t) => t.kind === "COLLECTION");
  if (
    products.some((t) => !PRODUCT_GID.test(t.gid)) ||
    collections.some((t) => !COLLECTION_GID.test(t.gid))
  ) {
    errors.targets = "Unknown product or collection";
  }
  if (products.length > 100) errors.targets = "At most 100 products";
  if (collections.length > 25) errors.targets = "At most 25 collections";

  if (input.tiers.length === 0) errors.tiers = "Add at least one tier";
  else if (input.tiers.length > 10) errors.tiers = "At most 10 tiers";
  else {
    const seen = new Set<number>();
    input.tiers.forEach((t, i) => {
      if (
        !Number.isInteger(t.minQuantity) ||
        t.minQuantity < 1 ||
        t.minQuantity > 100_000
      ) {
        errors[`tiers.${i}.minQuantity`] = "Whole number from 1 to 100000";
      } else if (seen.has(t.minQuantity)) {
        errors[`tiers.${i}.minQuantity`] =
          "Two tiers start at the same quantity";
      }
      seen.add(t.minQuantity);
      if (
        !(t.percentOff > 0 && t.percentOff <= 100) ||
        Math.round(t.percentOff * 100) !== t.percentOff * 100
      ) {
        errors[`tiers.${i}.percentOff`] =
          "Percent above 0, up to 100, two decimals";
      }
    });
    const sorted = [...input.tiers].sort(
      (a, b) => a.minQuantity - b.minQuantity,
    );
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].percentOff <= sorted[i - 1].percentOff) {
        errors.tiers = "Bigger quantities must get a bigger discount";
        break;
      }
    }
  }
  return errors;
}

export function normalizeTags(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.trim()).filter(Boolean))].sort();
}

export function toFunctionConfiguration(
  input: PricingRuleInput,
): FunctionConfiguration {
  return {
    title: input.title.trim(),
    eligibility: input.eligibility,
    productIds: input.targets
      .filter((t) => t.kind === "PRODUCT")
      .map((t) => t.gid),
    collectionIds: input.targets
      .filter((t) => t.kind === "COLLECTION")
      .map((t) => t.gid),
    customerTags:
      input.eligibility === "TAGGED_CUSTOMERS"
        ? normalizeTags(input.customerTags)
        : [],
    tiers: [...input.tiers].sort((a, b) => a.minQuantity - b.minQuantity),
  };
}

/** Same rule as extensions/tier-discount/src/pricing.rs best_tier, used for the admin price preview. */
export function previewPercentOff(
  tiers: TierInput[],
  quantity: number,
): number {
  const reached = tiers
    .filter(
      (t) =>
        t.minQuantity >= 1 &&
        t.percentOff > 0 &&
        t.percentOff <= 100 &&
        quantity >= t.minQuantity,
    )
    .sort((a, b) => b.minQuantity - a.minQuantity);
  return reached[0]?.percentOff ?? 0;
}
