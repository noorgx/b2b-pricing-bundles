// Bundle domain: validation and the cart transform configuration.

export interface ComponentInput {
  variantId: string;
  label: string;
  quantity: number;
}

export interface BundleInput {
  title: string;
  parentVariantId: string;
  percentOff: number;
  components: ComponentInput[];
}

/** Matches contracts/bundle-configuration.schema.json */
export interface BundleConfiguration {
  bundles: {
    parentVariantId: string;
    title: string;
    percentOff: number;
    components: { variantId: string; quantity: number }[];
  }[];
}

const VARIANT_GID = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
export const MAX_ACTIVE_BUNDLES = 100;

export function validateBundle(
  input: BundleInput,
): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  const title = input.title.trim();
  if (!title) errors.title = "Title is required";
  else if (title.length > 80)
    errors.title = "Title must be 80 characters or less";
  if (!VARIANT_GID.test(input.parentVariantId))
    errors.parentVariantId = "Pick the bundle product";
  if (!(input.percentOff >= 0 && input.percentOff <= 100))
    errors.percentOff = "Percent from 0 to 100";
  if (input.components.length === 0)
    errors.components = "Add at least one component";
  if (input.components.length > 10) errors.components = "At most 10 components";
  const ids = new Set<string>();
  input.components.forEach((c, i) => {
    if (!VARIANT_GID.test(c.variantId))
      errors[`components.${i}.variantId`] = "Pick a variant";
    if (c.variantId === input.parentVariantId)
      errors[`components.${i}.variantId`] = "A bundle cannot contain itself";
    if (ids.has(c.variantId))
      errors[`components.${i}.variantId`] = "Listed twice";
    ids.add(c.variantId);
    if (!Number.isInteger(c.quantity) || c.quantity < 1 || c.quantity > 2000) {
      errors[`components.${i}.quantity`] = "Whole number from 1 to 2000";
    }
  });
  return errors;
}

/** All active bundles of a shop go into one metafield (one cart transform per app per store). */
export function toBundleConfiguration(
  bundles: BundleInput[],
): BundleConfiguration {
  if (bundles.length > MAX_ACTIVE_BUNDLES) {
    throw new Error(
      `At most ${MAX_ACTIVE_BUNDLES} active bundles fit the function input limit`,
    );
  }
  return {
    bundles: [...bundles]
      .sort((a, b) => a.parentVariantId.localeCompare(b.parentVariantId))
      .map((b) => ({
        parentVariantId: b.parentVariantId,
        title: b.title.trim(),
        percentOff: b.percentOff,
        components: b.components.map((c) => ({
          variantId: c.variantId,
          quantity: c.quantity,
        })),
      })),
  };
}
