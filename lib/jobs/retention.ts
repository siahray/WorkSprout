import type { Job } from '@/lib/jobs/runner'
import { manilaDate } from '@/lib/due'

// Retention purge for the tables that grow forever: automation run claims,
// read notifications, and finished webhook deliveries. Each run handles one
// batch per user per table so a huge backlog drains over days instead of one
// giant delete; pending deliveries are never touched — they are the queue.

const DAY_MS = 24 * 60 * 60 * 1000

const NOTIFICATIONS_READ_DAYS = 180
const RUNS_DONE_DAYS = 90
const RUNS_FAILED_DAYS = 180
const DELIVERIES_DAYS = 30

// Rows deleted per select→delete round, per table, per user, per run.
const BATCH_ROWS = 200
const MAX_BATCHES = 25
// findDue scans at most this many candidate rows per table to discover users.
const MAX_CANDIDATES = 5000
// One cron run handles at most this many users; the rest are picked up next run.
const MAX_USERS = 1000

type PurgeFilter =
  | { column: string; op: 'lt'; value: string }
  | { column: string; op: 'eq'; value: string }
  | { column: string; op: 'in'; value: string[] }
  | { column: string; op: 'not_null' }

async function purgeBatched(
  admin: Parameters<Job['handle']>[0]['admin'],
  table: 'notifications' | 'automation_runs' | 'webhook_deliveries',
  userId: string,
  filters: PurgeFilter[],
): Promise<number> {
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    let query = admin.from(table).select('id').eq('user_id', userId)
    for (const f of filters) {
      if (f.op === 'lt') query = query.lt(f.column, f.value)
      else if (f.op === 'eq') query = query.eq(f.column, f.value)
      else if (f.op === 'in') query = query.in(f.column, f.value)
      else query = query.not(f.column, 'is', null)
    }
    const { data: rows, error } = await query.limit(BATCH_ROWS)
    if (error) throw new Error(`retention scan ${table}: ${error.message}`)
    if (!rows || rows.length === 0) return deleted

    const { error: deleteError } = await admin
      .from(table)
      .delete()
      .in(
        'id',
        rows.map((row) => row.id as string),
      )
    if (deleteError) throw new Error(`retention delete ${table}: ${deleteError.message}`)

    deleted += rows.length
    if (rows.length < BATCH_ROWS) return deleted
  }
  return deleted
}

type RetentionPayload = {
  notificationReadBefore: string
  runsDoneBefore: string
  runsFailedBefore: string
  deliveriesBefore: string
}

export const retentionJob: Job = {
  kind: 'system.retention',

  async findDue(admin) {
    const now = Date.now()
    const notificationReadBefore = new Date(now - NOTIFICATIONS_READ_DAYS * DAY_MS).toISOString()
    const runsDoneBefore = new Date(now - RUNS_DONE_DAYS * DAY_MS).toISOString()
    const runsFailedBefore = new Date(now - RUNS_FAILED_DAYS * DAY_MS).toISOString()
    const deliveriesBefore = new Date(now - DELIVERIES_DAYS * DAY_MS).toISOString()

    const [notifications, runsDone, runsFailed, deliveries] = await Promise.all([
      admin
        .from('notifications')
        .select('user_id')
        .not('read_at', 'is', null)
        .lt('read_at', notificationReadBefore)
        .limit(MAX_CANDIDATES),
      admin
        .from('automation_runs')
        .select('user_id')
        .eq('status', 'done')
        .lt('ran_at', runsDoneBefore)
        .limit(MAX_CANDIDATES),
      admin
        .from('automation_runs')
        .select('user_id')
        .eq('status', 'failed')
        .lt('ran_at', runsFailedBefore)
        .limit(MAX_CANDIDATES),
      admin
        .from('webhook_deliveries')
        .select('user_id')
        .in('status', ['delivered', 'failed'])
        .lt('created_at', deliveriesBefore)
        .limit(MAX_CANDIDATES),
    ])

    for (const res of [notifications, runsDone, runsFailed, deliveries]) {
      if (res.error) throw new Error(`retention scan: ${res.error.message}`)
    }

    const userIds = new Set<string>()
    for (const res of [notifications, runsDone, runsFailed, deliveries]) {
      for (const row of (res.data ?? []) as { user_id: string }[]) userIds.add(row.user_id)
    }

    const payload: RetentionPayload = {
      notificationReadBefore,
      runsDoneBefore,
      runsFailedBefore,
      deliveriesBefore,
    }
    const periodKey = `retention:${manilaDate(new Date(now))}`
    return [...userIds]
      .slice(0, MAX_USERS)
      .map((userId) => ({ userId, periodKey, payload }))
  },

  async handle({ admin, item }) {
    const p = item.payload as RetentionPayload
    const userId = item.userId

    // Order matters only for readability: each purge is independent and
    // idempotent — a crash mid-handle is reclaimed and simply re-deletes
    // whatever is still over the cutoff.
    await purgeBatched(admin, 'notifications', userId, [
      { column: 'read_at', op: 'not_null' },
      { column: 'read_at', op: 'lt', value: p.notificationReadBefore },
    ])
    await purgeBatched(admin, 'automation_runs', userId, [
      { column: 'status', op: 'eq', value: 'done' },
      { column: 'ran_at', op: 'lt', value: p.runsDoneBefore },
    ])
    await purgeBatched(admin, 'automation_runs', userId, [
      { column: 'status', op: 'eq', value: 'failed' },
      { column: 'ran_at', op: 'lt', value: p.runsFailedBefore },
    ])
    await purgeBatched(admin, 'webhook_deliveries', userId, [
      { column: 'status', op: 'in', value: ['delivered', 'failed'] },
      { column: 'created_at', op: 'lt', value: p.deliveriesBefore },
    ])
  },
}
