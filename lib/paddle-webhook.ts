import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Plan } from '@/lib/plans'

// Paddle webhook payload types + signature verification + row mapping.
// Kept free of 'server-only' so the pure pieces are unit-testable; the route
// in app/api/webhooks/paddle composes these with the admin Supabase client.

// ---------------------------------------------------------------------------
// Signature verification
// ---------------------------------------------------------------------------

// Paddle-Signature: ts=<unix seconds>;h1=<hex hmac-sha256>
// Signed payload is `${ts}:${rawBody}` keyed with the destination secret.
// Tolerance is wider than Paddle's 5s SDK default to survive clock skew and
// delayed retries — replays are harmless because the handler upserts.
const SIGNATURE_TOLERANCE_SECONDS = 300

export function verifyPaddleSignature(input: {
  rawBody: string
  signatureHeader: string | null
  secret: string
  nowSeconds?: number
}): boolean {
  const { signatureHeader, secret } = input
  if (!signatureHeader || !secret) return false

  let ts: string | undefined
  let h1: string | undefined
  for (const part of signatureHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const key = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    if (key === 'ts') ts = value
    else if (key === 'h1') h1 = value
  }
  if (!ts || !h1) return false

  const tsSeconds = Number(ts)
  if (!Number.isFinite(tsSeconds)) return false
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (Math.abs(now - tsSeconds) > SIGNATURE_TOLERANCE_SECONDS) return false

  const expected = createHmac('sha256', secret)
    .update(`${ts}:${input.rawBody}`)
    .digest()
  const candidate = Buffer.from(h1, 'hex')
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

// ---------------------------------------------------------------------------
// Event payloads (subset of the Paddle Billing subscription entity)
// ---------------------------------------------------------------------------

export type PaddleSubscriptionEvent = {
  event_id?: string
  event_type?: string
  occurred_at?: string
  data?: {
    id?: string
    status?: string
    customer_id?: string
    custom_data?: { user_id?: string } | null
    billing_cycle?: { interval?: string; frequency?: number } | null
    current_billing_period?: { starts_at?: string; ends_at?: string } | null
    scheduled_change?: { action?: string; effective_at?: string } | null
    items?: Array<{ price?: { id?: string } | null }> | null
  } | null
}

// Subscription statuses that grant plan access. 'past_due' keeps access while
// Paddle dunning retries the card; 'paused' and 'canceled' fall back to the
// base plan.
export const ENTITLED_STATUSES = ['trialing', 'active', 'past_due'] as const

export type SubscriptionRow = {
  user_id: string
  paddle_subscription_id: string
  paddle_customer_id: string
  plan: Plan
  status: string
  billing_interval: string | null
  currency_code: string | null
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  scheduled_change: unknown
  custom_data: unknown
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Maps a subscription.* webhook payload to a subscriptions table row.
// Returns null when the payload can't be mapped (missing ids, unknown price)
// — the route logs and acks so Paddle doesn't retry forever.
export function subscriptionRowFromEvent(
  data: NonNullable<PaddleSubscriptionEvent['data']>,
  plan: Plan,
): SubscriptionRow | null {
  const subscriptionId = data.id
  const customerId = data.customer_id
  const userId = data.custom_data?.user_id
  const status = data.status
  if (!subscriptionId || !customerId || !userId || !status) return null
  if (!UUID_RE.test(userId)) return null

  const interval = data.billing_cycle?.interval
  const frequency = data.billing_cycle?.frequency
  const billingInterval =
    interval && frequency ? `${frequency} ${interval}${frequency === 1 ? '' : 's'}` : null

  return {
    user_id: userId,
    paddle_subscription_id: subscriptionId,
    paddle_customer_id: customerId,
    plan,
    status,
    billing_interval: billingInterval,
    currency_code: null,
    current_period_start: data.current_billing_period?.starts_at ?? null,
    current_period_end: data.current_billing_period?.ends_at ?? null,
    cancel_at_period_end: data.scheduled_change?.action === 'cancel',
    scheduled_change: data.scheduled_change ?? null,
    custom_data: data.custom_data ?? null,
  }
}
