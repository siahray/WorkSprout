// Webhook delivery worker. `enqueue_webhook_deliveries` (a trigger on events)
// writes one pending row per matching endpoint in the same transaction as the
// event; this job POSTs each due row signed with the endpoint's secret and
// retries with exponential backoff until WEBHOOK_MAX_ATTEMPTS, then leaves it
// 'failed' — the dead-letter the Settings page shows.
//
// Runs through the shared job runner: each attempt claims an
// automation_runs row keyed `delivery:{id}:a{attempts}`, so a retried cron
// cannot double-send and a failed attempt simply becomes due again later.

import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Job } from '@/lib/jobs/runner'
import { logError, logInfo } from '@/lib/log'
import { decryptField } from '@/lib/field-crypto'
import {
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_TIMEOUT_MS,
  isPrivateIp,
  nextAttemptDelaySeconds,
  signWebhookPayload,
} from '@/lib/webhooks'

const BATCH_SIZE = 50

type DeliveryRow = {
  id: string
  endpoint_id: string
  user_id: string
  event_id: number
  attempts: number
  endpoint: {
    url: string
    secret: string
    active: boolean
  } | null
  event: {
    id: number
    type: string
    created_at: string
    payload: Record<string, unknown>
  } | null
}

/**
 * Resolves the hostname and refuses the delivery if ANY answer is private —
 * the DNS-level half of the SSRF guard (validateWebhookUrl only sees the
 * literal). Literal IPs skip resolution.
 */
async function resolvesToPublicIp(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return !isPrivateIp(host)
  try {
    const answers = await lookup(host, { all: true, verbatim: true })
    if (answers.length === 0) return false
    return answers.every((a) => !isPrivateIp(a.address))
  } catch {
    return false
  }
}

async function markDelivery(
  admin: Parameters<Job['handle']>[0]['admin'],
  id: string,
  update: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from('webhook_deliveries').update(update).eq('id', id)
  if (error) logError('webhook delivery update failed', { deliveryId: id, error })
}

export const webhookDeliveryJob: Job = {
  kind: 'webhook.deliver',

  async findDue(admin) {
    const { data, error } = await admin
      .from('webhook_deliveries')
      .select(
        'id, endpoint_id, user_id, event_id, attempts, endpoint:webhook_endpoints(url, secret, active), event:events(id, type, created_at, payload)',
      )
      .eq('status', 'pending')
      .lte('next_attempt_at', new Date().toISOString())
      .order('next_attempt_at', { ascending: true })
      .limit(BATCH_SIZE)

    if (error) throw new Error(`load webhook deliveries: ${error.message}`)

    return ((data ?? []) as unknown as DeliveryRow[]).map((row) => ({
      userId: row.user_id,
      // The attempt number is part of the key: each retry is a fresh claim,
      // and the payload carries it so handle() can refuse a stale attempt.
      periodKey: `delivery:${row.id}:a${row.attempts}`,
      payload: { deliveryId: row.id, expectedAttempts: row.attempts },
    }))
  },

  async handle({ admin, item }) {
    const { deliveryId, expectedAttempts } = item.payload as {
      deliveryId: string
      expectedAttempts: number
    }

    const { data: delivery, error } = await admin
      .from('webhook_deliveries')
      .select(
        'id, endpoint_id, user_id, event_id, attempts, status, endpoint:webhook_endpoints(url, secret, active), event:events(id, type, created_at, payload)',
      )
      .eq('id', deliveryId)
      .eq('user_id', item.userId)
      .maybeSingle()
    if (error) throw new Error(`load delivery: ${error.message}`)
    if (!delivery) return

    const row = delivery as unknown as DeliveryRow & { status: string }
    // A concurrent cron already moved this delivery on — this attempt is stale.
    if (row.status !== 'pending' || row.attempts !== expectedAttempts) return

    const endpoint = row.endpoint
    const event = row.event
    if (!endpoint || !endpoint.active || !event) {
      await markDelivery(admin, row.id, {
        status: 'failed',
        last_error: 'endpoint removed or disabled',
      })
      return
    }

    let url: URL
    try {
      url = new URL(endpoint.url)
    } catch {
      await markDelivery(admin, row.id, { status: 'failed', last_error: 'endpoint URL is invalid' })
      return
    }

    // DNS-level SSRF check on every attempt: a hostname that resolves
    // inwardly is refused even if it passed validation at registration.
    if (!(await resolvesToPublicIp(url.hostname))) {
      await markDelivery(admin, row.id, {
        status: 'failed',
        last_error: 'endpoint hostname does not resolve to a public address',
      })
      return
    }

    const rawBody = JSON.stringify({
      id: event.id,
      type: event.type,
      created_at: event.created_at,
      payload: event.payload,
    })

    let outcome: { ok: boolean; status: number | null; error: string | null }
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'WorkSprout-Webhook/1.0',
          'x-worksprout-event': event.type,
          'x-worksprout-delivery': row.id,
          'x-worksprout-signature': signWebhookPayload(decryptField(endpoint.secret) ?? endpoint.secret, rawBody),
        },
        body: rawBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      })
      outcome = response.ok
        ? { ok: true, status: response.status, error: null }
        : { ok: false, status: response.status, error: `HTTP ${response.status}` }
    } catch (error) {
      outcome = {
        ok: false,
        status: null,
        error: error instanceof Error ? error.message : String(error),
      }
    }

    if (outcome.ok) {
      await markDelivery(admin, row.id, {
        status: 'delivered',
        attempts: row.attempts + 1,
        last_status: outcome.status,
        last_error: null,
        delivered_at: new Date().toISOString(),
      })
      logInfo('webhook delivered', { deliveryId: row.id, event: event.type })
      return
    }

    const attempts = row.attempts + 1
    const dead = attempts >= WEBHOOK_MAX_ATTEMPTS
    await markDelivery(admin, row.id, {
      status: dead ? 'failed' : 'pending',
      attempts,
      last_status: outcome.status,
      last_error: outcome.error,
      ...(dead ? {} : { next_attempt_at: new Date(Date.now() + nextAttemptDelaySeconds(attempts) * 1000).toISOString() }),
    })
    if (dead) {
      logError('webhook delivery dead-lettered', {
        deliveryId: row.id,
        event: event.type,
        error: outcome.error,
      })
    }
  },
}
