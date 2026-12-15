// Pure tier progress logic, shared by the checkout block and its unit tests.
// Same thresholds as extensions/tier-discount/src/pricing.rs; collection-scoped rules
// are left to the discount function (checkout lines do not carry collection membership).

/**
 * @param {Array<{title:string, eligibility:string, productIds:string[], collectionIds:string[], tiers:{minQuantity:number, percentOff:number}[]}>} rules
 * @param {Array<{quantity:number, productId:string|null}>} lines
 * @param {{isB2B:boolean}} buyer
 */
export function tierProgress(rules, lines, buyer) {
  for (const rule of rules ?? []) {
    if (rule.collectionIds?.length) continue;
    if (rule.eligibility === "B2B_ONLY" && !buyer.isB2B) continue;
    if (rule.eligibility === "TAGGED_CUSTOMERS") continue; // customer tags are not visible here
    const targeted = lines.filter(
      (l) =>
        l.productId &&
        (rule.productIds.length === 0 || rule.productIds.includes(l.productId)),
    );
    const quantity = targeted.reduce((sum, l) => sum + l.quantity, 0);
    if (quantity === 0) continue;
    const tiers = [...rule.tiers].sort((a, b) => a.minQuantity - b.minQuantity);
    const reached =
      tiers.filter((t) => quantity >= t.minQuantity).at(-1) ?? null;
    const next = tiers.find((t) => quantity < t.minQuantity) ?? null;
    return {
      rule: rule.title,
      quantity,
      reached,
      next: next ? { ...next, missing: next.minQuantity - quantity } : null,
    };
  }
  return null;
}
