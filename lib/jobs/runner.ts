// The cron dispatcher. `/api/cron` calls `runScheduledJobs` with the service
// role; each job lists its due work, and every unit of work is claimed in
// `automation_runs` before any side effect happens.
//
// Exactly-once is impossible against an external email API, so the ordering
// is deliberate: the idempotent notification is written FIRST (its dedupe key
// makes the insert a no-op on retry), then the email, then the run is marked
// done. A reclaimed run that finds its notification already present skips the
// email — a kill between the two steps loses one reminder rather than sending
// it twice. A clean email failure deletes the notification so the retry can
// try again.

import type { SupabaseClient } from '@supabase/supabase-js'
import { logError, logInfo } from '@/lib/log'
import { createNotification } from '@/lib/notifications'
import { enqueueJob } from '@/lib/queue'
import { JOBS } from '@/lib/jobs'

export type DueItem = {
  userId: string
  periodKey: string
  payload?: Record<string, unknown>
}

export type JobContext = {
  admin: SupabaseClient
  item: DueItem
}

export type Job = {
  kind: string
  findDue: (admin: SupabaseClient) => Promise<DueItem[]>
  handle: (ctx: JobContext) => Promise<void>
}

// A 'running' row older than this is presumed crashed and may be reclaimed.
const STALE_RUNNING_MS = 15 * 60 * 1000
// A 'failed' row retries after this backoff — enough for a Resend outage to
// pass, short enough that a reminder still lands the same day.
const FAILED_RETRY_MS = 60 * 60 * 1000

// Returns the automation_runs id when this caller owns the run, null when the
// period was already claimed (or the claim itself failed).
async function claimRun(
  admin: SupabaseClient,
  userId: string,
  kind: string,
  periodKey: string,
): Promise<string | null> {
  const now = new Date()
  const { data, error } = await admin
    .from('automation_runs')
    .insert({
      user_id: userId,
      kind,
      period_key: periodKey,
      status: 'running',
      ran_at: now.toISOString(),
    })
    .select('id')
    .single()

  if (!error && data) return data.id as string
  if (error?.code !== '23505') {
    logError('automation run claim failed', { kind, periodKey, error })
    return null
  }

  // The unique key fired: either done/failed recently (skip), or stale enough
  // to reclaim. The conditional update is the actual claim — if two crons race,
  // only the first update's WHERE clause still matches.
  const runningCutoff = new Date(now.getTime() - STALE_RUNNING_MS).toISOString()
  const failedCutoff = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  const { data: reclaimed, error: reclaimError } = await admin
    .from('automation_runs')
    .update({ status: 'running', ran_at: now.toISOString(), error: null })
    .eq('user_id', userId)
    .eq('kind', kind)
    .eq('period_key', periodKey)
    .or(
      `and(status.eq.running,ran_at.lt.${runningCutoff}),and(status.eq.failed,ran_at.lt.${failedCutoff})`,
    )
    .select('id')

  if (reclaimError) {
    logError('automation run reclaim failed', { kind, periodKey, error: reclaimError })
    return null
  }
  return (reclaimed?.[0]?.id as string | undefined) ?? null
}

async function finishRun(
  admin: SupabaseClient,
  runId: string,
  status: 'done' | 'failed',
  error?: string,
): Promise<void> {
  const { error: updateError } = await admin
    .from('automation_runs')
    .update({ status, error: error ?? null })
    .eq('id', runId)
  if (updateError) logError('automation run finish failed', { runId, status, error: updateError })
}

async function notifyFailure(
  admin: SupabaseClient,
  kind: string,
  periodKey: string,
  userId: string,
  message: string,
): Promise<void> {
  const result = await createNotification(admin, {
    userId,
    kind: 'automation.failed',
    title: 'A scheduled task failed',
    body: `${kind} (${periodKey}): ${message}`,
    dedupeKey: `automation.failed:${kind}:${periodKey}`,
  })
  if (!result.ok) logError('automation failure notification failed', { kind, periodKey, error: result.error })
}

export type RunSummary = { ran: number; skipped: number; failed: number; queued: number }

export type ItemOutcome = 'ran' | 'skipped' | 'failed'

// Claims the automation_runs row, runs the handler, and records the outcome.
// Shared by the cron dispatcher and the QStash receiver — the claim is the
// mutex, so a job enqueued and also caught by a cron sweep still runs once.
export async function runJobItem(
  admin: SupabaseClient,
  job: Job,
  item: DueItem,
): Promise<ItemOutcome> {
  const runId = await claimRun(admin, item.userId, job.kind, item.periodKey)
  if (!runId) return 'skipped'

  try {
    await job.handle({ admin, item })
    await finishRun(admin, runId, 'done')
    return 'ran'
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logError('cron job failed', { job: job.kind, periodKey: item.periodKey, error })
    await finishRun(admin, runId, 'failed', message)
    await notifyFailure(admin, job.kind, item.periodKey, item.userId, message)
    return 'failed'
  }
}

// Find-due sweep shared by both dispatch modes.
async function dueItems(
  admin: SupabaseClient,
  jobs: Job[],
): Promise<{ job: Job; item: DueItem }[]> {
  const due: { job: Job; item: DueItem }[] = []
  for (const job of jobs) {
    try {
      for (const item of await job.findDue(admin)) due.push({ job, item })
    } catch (error) {
      logError('cron findDue failed', { job: job.kind, error })
    }
  }
  return due
}

// findDue stays sequential — each job issues one bounded query, and firing
// them in parallel would only multiply simultaneous DB load. The per-item
// work is what scales, so items run through a small worker pool instead.
const ITEM_CONCURRENCY = 10

export async function runScheduledJobs(
  admin: SupabaseClient,
  jobs: Job[] = JOBS,
): Promise<RunSummary> {
  const summary: RunSummary = { ran: 0, skipped: 0, failed: 0, queued: 0 }
  const work = await dueItems(admin, jobs)

  // Every item still claims its own automation_runs row before any side
  // effect, so parallel workers can't double-run the same period — the claim
  // is the same atomic insert/reclaim the sequential loop relied on.
  let cursor = 0
  const worker = async () => {
    while (cursor < work.length) {
      const { job, item } = work[cursor++]
      const outcome = await runJobItem(admin, job, item)
      if (outcome === 'ran') summary.ran += 1
      else if (outcome === 'failed') summary.failed += 1
      else summary.skipped += 1
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(ITEM_CONCURRENCY, work.length) }, () => worker()),
  )

  logInfo('cron run completed', { ...summary, items: work.length })
  return summary
}

// Queue mode: publish each due item to QStash and let /api/jobs/receive run
// it under the same automation_runs claim. A publish failure falls back to
// inline execution, so a QStash outage degrades to the old behavior instead
// of skipping work — and an unclaimed item is always safe to re-enqueue.
export async function dispatchScheduledJobs(
  admin: SupabaseClient,
  jobs: Job[] = JOBS,
): Promise<RunSummary> {
  const summary: RunSummary = { ran: 0, skipped: 0, failed: 0, queued: 0 }

  for (const { job, item } of await dueItems(admin, jobs)) {
    const queued = await enqueueJob({
      type: 'job.run',
      jobKind: job.kind,
      userId: item.userId,
      periodKey: item.periodKey,
      payload: item.payload,
    })
    if (queued) {
      summary.queued += 1
      continue
    }

    const outcome = await runJobItem(admin, job, item)
    if (outcome === 'ran') summary.ran += 1
    else if (outcome === 'failed') summary.failed += 1
    else summary.skipped += 1
  }

  logInfo('cron dispatch completed', { ...summary })
  return summary
}

// Queue mode: publish each due item to QStash and let /api/jobs/receive run
// it under the same automation_runs claim. A publish failure falls back to
// inline execution, so a QStash outage degrades to the old behavior instead
// of skipping work — and an unclaimed item is always safe to re-enqueue.
export async function dispatchScheduledJobs(
  admin: SupabaseClient,
  jobs: Job[] = JOBS,
): Promise<RunSummary> {
  const summary: RunSummary = { ran: 0, skipped: 0, failed: 0, queued: 0 }

  for (const { job, item } of await dueItems(admin, jobs)) {
    const queued = await enqueueJob({
      type: 'job.run',
      jobKind: job.kind,
      userId: item.userId,
      periodKey: item.periodKey,
      payload: item.payload,
    })
    if (queued) {
      summary.queued += 1
      continue
    }

    const outcome = await runJobItem(admin, job, item)
    if (outcome === 'ran') summary.ran += 1
    else if (outcome === 'failed') summary.failed += 1
    else summary.skipped += 1
  }

  logInfo('cron dispatch completed', { ...summary })
  return summary
}
