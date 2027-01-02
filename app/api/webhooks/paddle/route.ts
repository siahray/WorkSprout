import type { NextRequest } from 'next/server'
import { planForPriceId } from '@/lib/paddle-config'
import {
  subscriptionRowFromEvent,
  verifyPaddleSignature,
  type PaddleSubscriptionEvent,
} from '@/lib/paddle-webhook'
import { createAdminClient } from '@/lib/supabase/admin'
import { logError, logInfo, logWarn } from '@/lib/log'

// Paddle POSTs subscription lifecycle events here. We verify the
// Paddle-Signature header against the raw body, map the payload to a
// subscriptions row, and upsert on paddle_subscription_id — safe to replay
// because every subscription.* event carries the full entity state.
// Plan resolution lives in lib/plans.ts resolvePlan(), which reads the
// entitled rows this route maintains.

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function json(body: unknown, status = 200) {
  return Response.json(body, { status })
}

export async function POST(request: NextRequest) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET?.trim()
  if (!secret) {
    logError('paddle webhook hit without PADDLE_WEBHOOK_SECRET')
    return json({ error: 'Webhook is not configured.' }, 503)
  }

  const rawBody = await request.text()
  const verified = verifyPaddleSignature({
    rawBody,
    signatureHeader: request.headers.get('paddle-signature'),
    secret,
  })
  if (!verified) return json({ error: 'Invalid signature.' }, 401)

  let event: PaddleSubscriptionEvent
  try {
    event = JSON.parse(rawBody) as PaddleSubscriptionEvent
  } catch {
    return json({ error: 'Invalid JSON.' }, 400)
  }

  const eventType = event.event_type ?? ''
  // We subscribe to all subscription.* events; anything else is acked and
  // ignored so Paddle doesn't retry deliveries we don't handle.
  if (!eventType.startsWith('subscription.')) {
    return json({ ok: true, ignored: eventType || 'unknown' })
  }

  const data = event.data
  if (!data?.id) return json({ error: 'Missing subscription id.' }, 400)

  // Map the first item's price back to a plan. Multi-item subscriptions aren't
  // a thing we sell — take the first recurring price.
  const priceId = data.items?.[0]?.price?.id ?? null
  const plan = planForPriceId(priceId)
  if (!plan) {
    logError('paddle webhook: unknown price id', {
      subscriptionId: data.id,
      priceId,
      eventType,
    })
    // Ack anyway — retrying won't fix an unmapped price, and the subscription
    // row would be stale either way until config is corrected.
    return json({ ok: true, ignored: 'unknown_price' })
  }

  const row = subscriptionRowFromEvent(data, plan)
  if (!row) {
    // custom_data.user_id missing means the checkout didn't carry it — can
    // happen for subscriptions created outside our checkout flow.
    logWarn('paddle webhook: subscription missing user mapping', {
      subscriptionId: data.id,
      eventType,
    })
    return json({ ok: true, ignored: 'unmapped_user' })
  }

  const supabase = createAdminClient()
  const { error } = await supabase.from('subscriptions').upsert(
    {
      ...row,
      // Keep the latest price→plan mapping honest on every event.
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'paddle_subscription_id' },
  )

  if (error) {
    logError('paddle webhook: subscription upsert failed', {
      subscriptionId: data.id,
      eventType,
      error: error.message,
    })
    return json({ error: 'Failed to record subscription.' }, 500)
  }

  logInfo('paddle webhook: subscription synced', {
    subscriptionId: data.id,
    userId: row.user_id,
    plan: row.plan,
    status: row.status,
    eventType,
  })
  return json({ ok: true })
}
