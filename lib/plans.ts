// Plan tiers and entitlements — the single source of truth for what each
// plan unlocks. See docs/plans.md for the full matrix and rationale.
//
// Resolution order in resolvePlan(): an entitled Paddle subscription
// (trialing/active/past_due) wins; otherwise profiles.plan is the base
// entitlement — 'tree' while beta runs, 'sprout' after the paid launch
// migration flips the default.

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
  // Seedling — the "get paid" loop
  quotations: 'seedling',
  portal: 'seedling',
  paymentClaims: 'seedling',
  paymentMethods: 'seedling',
  recurringInvoices: 'seedling',
  recurringExpenses: 'seedling',
  serviceRates: 'seedling',
  projectTemplates: 'seedling',
  // Sapling — "run the business"
  multiCurrency: 'sapling',
  inbox: 'sapling',
  automationPrefs: 'sapling',
  aiFeatures: 'sapling',
  advancedReports: 'sapling',
  // Tree — "integrate & scale"
  apiAccess: 'tree',
  webhooks: 'tree',
  whiteLabelPortal: 'tree',
  prioritySupport: 'sapling',
  dedicatedSupport: 'tree',
  teamSeats: 'tree', // backlog — see docs/team-workspaces.md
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
  sprout: { clients: 2, activeProjects: 2, invoices: 5, seats: 1 },
  seedling: { clients: null, activeProjects: null, invoices: null, seats: 1 },
  sapling: { clients: null, activeProjects: null, invoices: null, seats: 1 },
  tree: { clients: null, activeProjects: null, invoices: null, seats: 3 },
}

// What a user gets while beta runs / before billing exists.
export const CURRENT_PLAN: Plan = 'tree'

import type { SupabaseClient } from '@supabase/supabase-js'

// Subscription statuses that grant plan access — mirrors ENTITLED_STATUSES
// in lib/paddle-webhook.ts. 'past_due' keeps access while Paddle dunning
// retries the card; 'paused'/'canceled' fall back to the base plan.
const ENTITLED_SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due']

function isPlan(value: unknown): value is Plan {
  return typeof value === 'string' && (PLANS as readonly string[]).includes(value)
}

// The user's resolved plan. An entitled Paddle subscription wins; otherwise
// profiles.plan is the base entitlement (beta 'tree', post-launch 'sprout').
// Falls back to CURRENT_PLAN on missing rows or bad values so a data hiccup
// never locks anyone out. Two indexed lookups at most; callers that need it
// across a request should resolve once and pass it down.
export async function resolvePlan(
  supabase: SupabaseClient,
  userId: string,
): Promise<Plan> {
  const { data: subscription } = await supabase
    .from('subscriptions')
    .select('plan')
    .eq('user_id', userId)
    .in('status', ENTITLED_SUBSCRIPTION_STATUSES)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (subscription && isPlan(subscription.plan)) return subscription.plan

  const { data } = await supabase
    .from('profiles')
    .select('plan')
    .eq('id', userId)
    .maybeSingle()
  return isPlan(data?.plan) ? data.plan : CURRENT_PLAN
}

// Limit check for server actions. Returns an error string to show the user,
// or null when under the cap. The count query stays in the action so the
// check and the insert can't drift apart.
export function planLimitError(
  plan: Plan,
  resource: 'clients' | 'activeProjects' | 'invoices',
  currentCount: number,
): string | null {
  const limit = PLAN_LIMITS[plan][resource]
  if (limit === null || currentCount < limit) return null
  const label = PLAN_LABELS[plan]
  const noun = resource === 'activeProjects' ? 'active projects' : resource
  return `You've reached the ${label} plan limit of ${limit} ${noun}. Upgrade your plan to add more.`
}

// Server-action gate for plan-locked features. Same contract as
// planLimitError: error string to return, or null when allowed.
export function featureError(plan: Plan, feature: Feature): string | null {
  if (featureAllowed(plan, feature)) return null
  return `${titleFor(feature)} is included in ${PLAN_LABELS[FEATURE_MINIMUMS[feature]]} and above. Upgrade your plan to use it.`
}

function titleFor(feature: Feature): string {
  return feature.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
}
