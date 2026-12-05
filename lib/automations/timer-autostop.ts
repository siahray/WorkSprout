// Auto-stop runaway timers: an open time entry older than 8 hours is stopped
// at start + 8h and flagged for review. The flag clears when the user edits
// the entry (update_manual_entry resets needs_review), so "reviewed" means a
// human actually looked.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { loadAutomationPrefs } from '@/lib/automation-prefs'

export const AUTO_STOP_HOURS = 8
// Widest configurable cap — the query scans this far back and each user's own
// autostopHours decide which entries actually stop.
const MAX_AUTO_STOP_HOURS = 24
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

export function autoStopDurationMinutes(
  entry: {
    start_time: string
    paused_at: string | null
    paused_seconds: number | null
  },
  hours = AUTO_STOP_HOURS,
): number {
  const end = autoStopEnd(entry.start_time, hours)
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
    const now = Date.now()
    const cutoff = new Date(now - MAX_AUTO_STOP_HOURS * HOUR_MS).toISOString()
    const { data, error } = await admin
      .from('time_entries')
      .select('id, user_id, start_time, paused_at, paused_seconds, task:tasks(title, project:projects(name))')
      .is('end_time', null)
      .lt('start_time', cutoff)

    if (error) throw new Error(`load open time entries: ${error.message}`)

    const entries = (data ?? []) as unknown as OpenEntry[]
    if (entries.length === 0) return []

    // Users who turned off timer auto-stop keep runaway timers running; the
    // rest get their own cap hours.
    const prefs = await loadAutomationPrefs(admin, [...new Set(entries.map((e) => e.user_id))])

    const items = []
    for (const entry of entries) {
      const userPrefs = prefs.get(entry.user_id)
      if (userPrefs?.timerAutostop === false) continue
      const hours = userPrefs?.autostopHours ?? AUTO_STOP_HOURS
      if (new Date(entry.start_time).getTime() + hours * HOUR_MS > now) continue
      items.push({
        userId: entry.user_id,
        periodKey: entry.id,
        payload: { entryId: entry.id, hours },
      })
    }
    return items
  },

  async handle({ admin, item }) {
    const { entryId, hours } = item.payload as { entryId: string; hours?: number }
    const capHours = hours ?? AUTO_STOP_HOURS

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
        end_time: autoStopEnd(entry.start_time as string, capHours).toISOString(),
        paused_at: null,
        duration_minutes: autoStopDurationMinutes(entry as OpenEntry, capHours),
        needs_review: true,
      })
      .eq('id', entryId)
      .is('end_time', null)
    if (updateError) throw new Error(`stop time entry: ${updateError.message}`)

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'time.autostop',
      title: `Timer auto-stopped after ${capHours} hours`,
      body: `A timer was still running, so it was capped at ${capHours} hours and flagged for review on the Time page.`,
      href: '/time',
      dedupeKey: `time.autostop:${entryId}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
