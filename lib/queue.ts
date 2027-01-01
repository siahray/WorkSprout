import 'server-only'

// QStash-backed job queue. When configured, cron finds due work and publishes
// each item here instead of executing it inside the cron invocation — the
// receiver at /api/jobs/receive then runs it under the same automation_runs
// claim, so exactly-once semantics are unchanged. QStash gives per-item
// isolation (one HTTP call = one job = its own function duration) and its own
// retries/DLQ as a backstop; the DB claim remains the source of truth.
//
// Env-gated like Redis: unconfigured deploys run everything inline as before.

import { siteUrl } from '@/lib/site'
import { logError } from '@/lib/log'

export const QUEUE_RECEIVER_PATH = '/api/jobs/receive'

export type QueuedJob = {
  type: 'job.run'
  jobKind: string
  userId: string
  periodKey: string
  payload?: Record<string, unknown>
}

export function queueConfigured(): boolean {
  return Boolean(process.env.QSTASH_TOKEN?.trim())
}

// Publishes one job to the receiver. Returns false on any failure — callers
// fall back to inline execution, and an unclaimed item is simply picked up by
// the next cron sweep.
export async function enqueueJob(job: QueuedJob): Promise<boolean> {
  const token = process.env.QSTASH_TOKEN?.trim()
  if (!token) return false

  let destination: string
  try {
    destination = `${await siteUrl()}${QUEUE_RECEIVER_PATH}`
  } catch {
    return false
  }
  if (!destination.startsWith('https://')) {
    // QStash cannot reach localhost — local dev always runs inline.
    return false
  }

  try {
    const res = await fetch(`https://qstash.upstash.io/v2/publish/${destination}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        // Our own retry policy lives in automation_runs/webhook_deliveries —
        // QStash retries would only race it.
        'upstash-retries': '0',
      },
      body: JSON.stringify(job),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      logError('qstash publish failed', { status: res.status, type: job.type })
      return false
    }
    return true
  } catch (error) {
    logError('qstash publish error', { error, type: job.type })
    return false
  }
}
