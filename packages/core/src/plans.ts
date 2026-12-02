/**
 * Subscription plans. PRICES ARE PLACEHOLDERS — set real pricing before launch.
 * Paid plans allow metered overage (billed per extra scan) up to `overageCapFactor` × quota;
 * the free plan stops at its quota.
 */

export const PLAN_IDS = ["free", "starter", "growth", "scale"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface Plan {
  id: PlanId;
  name: string;
  scanQuota: number;
  /** Monthly price in INR (Razorpay) and USD (Shopify Billing). */
  priceInr: number;
  priceUsd: number;
  /** Per scan above the quota. 0 = hard stop at quota. */
  overageInr: number;
  overageUsd: number;
  overageCapFactor: number;
  features: string[];
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    scanQuota: 100,
    priceInr: 0,
    priceUsd: 0,
    overageInr: 0,
    overageUsd: 0,
    overageCapFactor: 1,
    features: ["100 scans / month", "Hosted page + embed", "Shopify app"],
  },
  starter: {
    id: "starter",
    name: "Starter",
    scanQuota: 1000,
    priceInr: 4999,
    priceUsd: 59,
    overageInr: 6,
    overageUsd: 0.07,
    overageCapFactor: 3,
    features: ["1,000 scans / month", "Widget customisation", "Analytics"],
  },
  growth: {
    id: "growth",
    name: "Growth",
    scanQuota: 5000,
    priceInr: 19999,
    priceUsd: 239,
    overageInr: 5,
    overageUsd: 0.06,
    overageCapFactor: 3,
    features: ["5,000 scans / month", "REST API", "Priority support"],
  },
  scale: {
    id: "scale",
    name: "Scale",
    scanQuota: 20000,
    priceInr: 59999,
    priceUsd: 699,
    overageInr: 4,
    overageUsd: 0.05,
    overageCapFactor: 3,
    features: ["20,000 scans / month", "Dedicated onboarding", "Custom knowledge base"],
  },
};

export function planFor(id: string | null | undefined): Plan {
  return PLANS[(id ?? "free") as PlanId] ?? PLANS.free;
}

/** Hard ceiling for scans this period, including allowed overage. */
export function scanCeiling(plan: Plan, quota = plan.scanQuota): number {
  return plan.overageInr > 0 || plan.overageUsd > 0
    ? Math.floor(quota * plan.overageCapFactor)
    : quota;
}

/** Markets with ingredient-rule support (ISO 3166-1 alpha-2). */
export const MARKETS_SUPPORTED = ["IN", "US", "GB", "AE", "SG", "AU", "CA", "EU"] as const;
