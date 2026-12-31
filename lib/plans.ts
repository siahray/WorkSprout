// Plan tiers and entitlements — the single source of truth for what each
// plan unlocks. See docs/plans.md for the full matrix and rationale.
//
// Billing isn't built yet: `profiles.plan` doesn't exist, so today every
// user effectively resolves to 'sprout'... except nothing enforces gates
// yet either. When subscriptions ship, resolve the plan from the
// subscriptions table and keep these constants unchanged.

export const PLANS = ['sprout', 'seedling', 'sapling', 'tree'] as const
export type Plan = (typeof PLANS)[number]

export const PLAN_LABELS: Record<Plan, string> = {
  sprout: 'Sprout',
  seedling: 'Seedling',
  sapling: 'Sapling',
  tree: 'Tree',
}

// Higher index = more access. Used for "at least plan X" checks.
export const PLAN_RANK: Record<Plan, number> = {
  sprout: 0,
  seedling: 1,
  sapling: 2,
  tree: 3,
}

export function planAtLeast(plan: Plan, minimum: Plan): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[minimum]
}

// Feature gates: the minimum plan that unlocks each feature. Anything not
// listed here is available on every plan.
export const FEATURE_MINIMUMS = {
  quotations: 'seedling',
  portal: 'seedling',
  paymentClaims: 'seedling',
  paymentMethods: 'seedling',
  recurringInvoices: 'seedling',
  recurringExpenses: 'seedling',
  serviceRates: 'seedling',
  projectTemplates: 'seedling',
  multiCurrency: 'seedling',
  inbox: 'seedling',
  automationPrefs: 'seedling',
  advancedReports: 'seedling',
  apiAccess: 'sapling',
  webhooks: 'sapling',
  aiFeatures: 'sapling',
  prioritySupport: 'sapling',
  dedicatedSupport: 'tree',
  teamSeats: 'tree',
} as const satisfies Record<string, Plan>

export type Feature = keyof typeof FEATURE_MINIMUMS

export function featureAllowed(plan: Plan, feature: Feature): boolean {
  return planAtLeast(plan, FEATURE_MINIMUMS[feature])
}

// Count-based limits. null = unlimited.
export const PLAN_LIMITS: Record<Plan, {
  clients: number | null
  activeProjects: number | null
  invoices: number | null
  seats: number | null
}> = {
  sprout: { clients: 3, activeProjects: 3, invoices: 10, seats: 1 },
  seedling: { clients: null, activeProjects: null, invoices: null, seats: 1 },
  sapling: { clients: null, activeProjects: null, invoices: null, seats: 1 },
  tree: { clients: null, activeProjects: null, invoices: null, seats: 3 },
}

// What a user gets while beta runs / before billing exists.
export const CURRENT_PLAN: Plan = 'tree'
