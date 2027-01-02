import { NextResponse } from 'next/server'
import { Receiver } from '@upstash/qstash'
import { createAdminClient, adminClientConfigured } from '@/lib/supabase/admin'
import { runJobItem, type DueItem } from '@/lib/jobs/runner'
import { JOBS } from '@/lib/jobs'
import { queueConfigured, type QueuedJob } from '@/lib/queue'
import { logError, logInfo } from '@/lib/log'

// QStash delivers queued cron items here — one message per invocation, so each
// job gets its own function duration instead of sharing the cron budget.
// Requests are signature-verified; the automation_runs claim inside
// runJobItem is the idempotency boundary, same as the inline path.

function receiver(): Receiver | null {
  const current = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim()
  const next = process.env.QSTASH_NEXT_SIGNING_KEY?.trim()
  if (!current && !next) return null
  return new Receiver({ currentSigningKey: current, nextSigningKey: next })
}

export async function POST(request: Request) {
  if (!queueConfigured() || !adminClientConfigured()) {
    return NextResponse.json({ error: 'queue not configured' }, { status: 503 })
  }
  const verify = receiver()
  if (!verify) {
    return NextResponse.json({ error: 'queue not configured' }, { status: 503 })
  }

  const body = await request.text()
  const signature = request.headers.get('upstash-signature')
  if (!signature) {
    return NextResponse.json({ error: 'unsigned request' }, { status: 401 })
  }
  try {
    await verify.verify({ signature, body })
  } catch {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  }

  let job: QueuedJob
  try {
    job = JSON.parse(body) as QueuedJob
  } catch {
    return NextResponse.json({ error: 'bad payload' }, { status: 400 })
  }
  if (job.type !== 'job.run' || typeof job.jobKind !== 'string') {
    return NextResponse.json({ error: 'unknown job type' }, { status: 400 })
  }

  const target = JOBS.find((j) => j.kind === job.jobKind)
  if (!target) {
    // The job was unregistered between enqueue and delivery — ack so QStash
    // doesn't retry a message that can never succeed.
    logInfo('queue message for unknown job kind', { jobKind: job.jobKind })
    return NextResponse.json({ ok: true, outcome: 'unknown-kind' })
  }

  const item: DueItem = {
    userId: job.userId,
    periodKey: job.periodKey,
    payload: job.payload,
  }

  try {
    const outcome = await runJobItem(createAdminClient(), target, item)
    return NextResponse.json({ ok: true, outcome })
  } catch (error) {
    logError('queue job crashed', { jobKind: job.jobKind, periodKey: job.periodKey, error })
    // 500 makes QStash retry per its policy; the automation_runs claim still
    // prevents double-execution if a retry races a cron sweep.
    return NextResponse.json({ error: 'job failed' }, { status: 500 })
  }
}
