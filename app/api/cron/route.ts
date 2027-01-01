import { NextResponse } from 'next/server'
import { createAdminClient, adminClientConfigured } from '@/lib/supabase/admin'
import { runScheduledJobs, dispatchScheduledJobs } from '@/lib/jobs/runner'
import { jobsForCronGroup } from '@/lib/jobs'
import { queueConfigured } from '@/lib/queue'
import { logError } from '@/lib/log'
import { cronSecretMatches } from '@/lib/cron-auth'

// The daily run processes every due item across all users; with the runner's
// worker pool this stays well inside the limit, but the ceiling matters —
// a truncated run would silently skip that day's date-keyed reminders.
// 60s is the Hobby-plan ceiling; raise it (and re-add the ?group=fast cron
// in vercel.json) when the project moves to Pro.
export const maxDuration = 60

// Vercel Cron calls this on the schedule in vercel.json. When CRON_SECRET is
// set, Vercel sends it as `Authorization: Bearer <secret>`; anything else is
// rejected. The runner uses the service role, so every job scopes itself to
// the user_id on the rows it touches.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  if (!cronSecretMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  if (!adminClientConfigured()) {
    return NextResponse.json({ error: 'service role not configured' }, { status: 503 })
  }

  try {
    // ?group=fast runs only the sub-daily jobs (webhook delivery, call
    // reminders); the default entry runs everything as the daily backstop.
    const group = new URL(request.url).searchParams.get('group')
    const jobs = jobsForCronGroup(group)
    const admin = createAdminClient()
    // With QStash configured the cron only schedules: each due item is
    // published to /api/jobs/receive and executed there under the same
    // automation_runs claim, so the invocation stays short no matter how
    // much work is due. Publish failures fall back to inline execution.
    const summary = queueConfigured()
      ? await dispatchScheduledJobs(admin, jobs)
      : await runScheduledJobs(admin, jobs)
    return NextResponse.json({ ok: true, group: group ?? 'daily', mode: queueConfigured() ? 'queue' : 'inline', ...summary })
  } catch (error) {
    logError('cron run crashed', { error })
    return NextResponse.json({ error: 'cron run failed' }, { status: 500 })
  }
}
