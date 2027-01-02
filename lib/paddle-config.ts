import type { Plan } from '@/lib/plans'

// Paddle environment + price configuration. Safe to import anywhere — nothing
// here is secret (the API key lives only in lib/paddle.ts server calls).
// Setup checklist: docs/billing.md.
//
// Env vars:
//   PADDLE_ENV                — 'sandbox' | 'live' (default: sandbox)
//   PADDLE_PRICE_SEEDLING     — Paddle price id for Seedling (monthly)
//   PADDLE_PRICE_SAPLING      — Paddle price id for Sapling (monthly)
//   PADDLE_PRICE_TREE         — Paddle price id for Tree (monthly)
//   NEXT_PUBLIC_PADDLE_CLIENT_TOKEN — client-side token for Paddle.js

export type PaddleEnv = 'sandbox' | 'live'

export function paddleEnv(): PaddleEnv {
  return process.env.PADDLE_ENV?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox'
}

export function paddleApiBase(): string {
  return paddleEnv() === 'live'
    ? 'https://api.paddle.com'
    : 'https://sandbox-api.paddle.com'
}

// Paddle.js `environment` option values.
export function paddleJsEnvironment(): 'sandbox' | 'production' {
  return paddleEnv() === 'live' ? 'production' : 'sandbox'
}

export function paddleClientToken(): string | null {
  return process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN?.trim() || null
}

// ---------------------------------------------------------------------------
// Price ↔ plan mapping
// ---------------------------------------------------------------------------

// Paid tiers only — Sprout is the free base plan and has no Paddle price.
const PRICE_ENV_VARS: Partial<Record<Plan, string>> = {
  seedling: 'PADDLE_PRICE_SEEDLING',
  sapling: 'PADDLE_PRICE_SAPLING',
  tree: 'PADDLE_PRICE_TREE',
}

export const PAID_PLANS = Object.keys(PRICE_ENV_VARS) as Plan[]

export function paddlePriceIdForPlan(plan: Plan): string | null {
  const envVar = PRICE_ENV_VARS[plan]
  if (!envVar) return null
  return process.env[envVar]?.trim() || null
}

// Reverse lookup for webhook payloads. Returns null for unknown/absent ids —
// callers log and skip rather than guess a plan.
export function planForPriceId(priceId: string | null | undefined): Plan | null {
  if (!priceId) return null
  for (const plan of PAID_PLANS) {
    if (paddlePriceIdForPlan(plan) === priceId) return plan
  }
  return null
}

export function paddleConfigured(): boolean {
  return Boolean(
    process.env.PADDLE_API_KEY?.trim() &&
      process.env.PADDLE_WEBHOOK_SECRET?.trim() &&
      PAID_PLANS.every((plan) => paddlePriceIdForPlan(plan)),
  )
}
