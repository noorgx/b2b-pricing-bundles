// Plan catalog. Billing amounts live here and in shopify.server.ts billing config.
export const PLANS = {
  STARTER: { name: "Starter", priceUsd: 19, activeRules: 3, activeBundles: 5 },
  GROWTH: { name: "Growth", priceUsd: 49, activeRules: 50, activeBundles: 100 },
} as const;

export type PaidPlan = keyof typeof PLANS;

export function limitsFor(plan: "NONE" | PaidPlan) {
  return plan === "NONE" ? { activeRules: 0, activeBundles: 0 } : PLANS[plan];
}
