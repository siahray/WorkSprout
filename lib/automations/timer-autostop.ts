// Auto-stop runaway timers: an open time entry older than 8 hours is stopped
// at start + 8h and flagged for review. The flag clears when the user edits
// the entry (update_manual_entry resets needs_review), so "reviewed" means a
// human actually looked.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'

export const AUTO_STOP_HOURS = 8
const HOUR_MS = 60 * 60 * 1000

export type OpenEntry = {
  id: string
  user_id: string
  start_time: string
  paused_at: string | null
  paused_seconds: number | null
  task: { project: { name: string } | null; title: string } | null
}

// Wall-clock cap: end = start + 8h, with paused time still excluded from the
// billable duration (same formula stop_timer uses, evaluated at the cap).
export function autoStopEnd(startTime: string, hours = AUTO_STOP_HOURS): Date {
  return new Date(new Date(startTime).getTime() + hours * HOUR_MS)
}

export function autoStopDurationMinutes(entry: {
  start_time: string
  paused_at: string | null
  paused_seconds: number | null
}): number {
  const end = autoStopEnd(entry.start_time)
  const start = new Date(entry.start_time).getTime()
  let pausedMs = (entry.paused_seconds ?? 0) * 1000
  if (entry.paused_at) {
    pausedMs += Math.max(0, end.getTime() - new Date(entry.paused_at).getTime())
  }
  return Math.max(0, Math.round((end.getTime() - start - pausedMs) / 60000))
}

export const timerAutostopJob: Job = {
  kind: 'time.autostop',

  async findDue(admin) {
    const cutoff = new Date(Date.now() - AUTO_STOP_HOURS * HOUR_MS).toISOString()
    const { data, error } = await admin
      .from('time_entries')
      .select('id, user_id, start_time, paused_at, paused_seconds, task:tasks(title, project:projects(name))')
      .is('end_time', null)
      .lt('start_time', cutoff)

    if (error) throw new Error(`load open time entries: ${error.message}`)

    return ((data ?? []) as unknown as OpenEntry[]).map((entry) => ({
      userId: entry.user_id,
      periodKey: entry.id,
      payload: { entryId: entry.id },
    }))
  },

  async handle({ admin, item }) {
    const entryId = (item.payload as { entryId: string }).entryId

    const { data: entry, error } = await admin
      .from('time_entries')
      .select('id, user_id, start_time, paused_at, paused_seconds')
      .eq('id', entryId)
      .eq('user_id', item.userId)
      .is('end_time', null)
      .maybeSingle()
    if (error) throw new Error(`load time entry: ${error.message}`)
    if (!entry) return // already stopped — a previous run or the user got there first

    const { error: updateError } = await admin
      .from('time_entries')
      .update({
        end_time: autoStopEnd(entry.start_time as string).toISOString(),
        paused_at: null,
        duration_minutes: autoStopDurationMinutes(entry as OpenEntry),
        needs_review: true,
      })
      .eq('id', entryId)
      .is('end_time', null)
    if (updateError) throw new Error(`stop time entry: ${updateError.message}`)

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'time.autostop',
      title: 'Timer auto-stopped after 8 hours',
      body: 'A timer was still running, so it was capped at 8 hours and flagged for review on the Time page.',
      href: '/time',
      dedupeKey: `time.autostop:${entryId}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
