// Daily brief: one in-app notification per user each morning (Manila time)
// summarising the day — todos due, calls scheduled, invoices overdue. In-app
// only; an email digest is a later, opt-in decision.
//
// The period key is the Manila date, so the first cron run after 7am claims
// the day and later runs skip it.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { manilaToday, OVERDUE_STEPS } from '@/lib/jobs/overdue-invoices'
import { parseAutomationPrefs } from '@/lib/automation-prefs'

// The brief waits until morning Manila time — a 12:15am "good morning" is a
// bug. Users pick their own hour (5–12); this is the earliest anyone can set.
const EARLIEST_BRIEF_HOUR = 5

export function manilaHour(now: Date = new Date()): number {
  const manila = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  return manila.getUTCHours()
}

// Manila midnight-to-midnight as UTC instants, for "today" range queries.
export function manilaDayBounds(date: string): { start: string; end: string } {
  const start = Date.parse(`${date}T00:00:00+08:00`)
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + 24 * 60 * 60 * 1000).toISOString(),
  }
}

type ProfileRow = { id: string; automation_prefs: unknown }

export const dailyBriefJob: Job = {
  kind: 'daily.brief',

  async findDue(admin) {
    const hour = manilaHour()
    if (hour < EARLIEST_BRIEF_HOUR) return []

    const { data, error } = await admin.from('profiles').select('id, automation_prefs')
    if (error) throw new Error(`load profiles: ${error.message}`)

    const today = manilaToday()
    return ((data ?? []) as ProfileRow[])
      .map((profile) => ({ profile, prefs: parseAutomationPrefs(profile.automation_prefs) }))
      .filter(({ prefs }) => prefs.dailyBrief && hour >= prefs.dailyBriefHour)
      .map(({ profile }) => ({
        userId: profile.id,
        periodKey: `brief:${today}`,
      }))
  },

  async handle({ admin, item }) {
    const today = manilaToday()
    const { start, end } = manilaDayBounds(today)

    const earliestOverdue = new Date(
      Date.parse(`${today}T00:00:00Z`) - OVERDUE_STEPS[0] * 24 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10)

    const [todosRes, callsRes, invoicesRes] = await Promise.all([
      admin
        .from('todos')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', item.userId)
        .eq('due_date', today)
        .is('completed_at', null),
      admin
        .from('calls')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', item.userId)
        .eq('status', 'scheduled')
        .gte('scheduled_at', start)
        .lt('scheduled_at', end),
      admin
        .from('invoice_balances')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', item.userId)
        .eq('base_status', 'sent')
        .not('due_date', 'is', null)
        .lte('due_date', earliestOverdue)
        .gt('balance', 0),
    ])

    const todos = todosRes.count ?? 0
    const calls = callsRes.count ?? 0
    const overdue = invoicesRes.count ?? 0
    if (todos === 0 && calls === 0 && overdue === 0) return

    const parts: string[] = []
    if (todos > 0) parts.push(`${todos} to-do${todos === 1 ? '' : 's'} due today`)
    if (calls > 0) parts.push(`${calls} call${calls === 1 ? '' : 's'} scheduled`)
    if (overdue > 0) parts.push(`${overdue} invoice${overdue === 1 ? '' : 's'} overdue`)

    const result = await createNotification(admin, {
      userId: item.userId,
      kind: 'daily.brief',
      title: 'Your day at a glance',
      body: `${parts.join(' · ')}.`,
      href: '/dashboard',
      dedupeKey: `daily.brief:${today}`,
    })
    if (!result.ok) throw new Error(`notification: ${result.error}`)
  },
}
