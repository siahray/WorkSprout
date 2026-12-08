// Call reminders: an in-app notification 3 days, 24 hours, and 1 hour before a
// scheduled call. In-app only — the client already gets the invite email, and
// the freelancer is the one who needs the nudge.
//
// A reminder only fires when the call was booked at least that lead time
// ahead, so booking a call for tomorrow never back-fires a "3 days away" ping.

import type { DueItem, Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { callWhen } from '@/lib/call'
import { loadAutomationPrefs } from '@/lib/automation-prefs'

export type CallReminderKind = 'd3' | 'h24' | 'h1'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
export const CALL_REMINDER_HORIZON_MS = 3 * DAY_MS

// Which reminders are due right now. Pure so the window logic is testable.
export function callReminderKinds(input: {
  scheduledAt: string | Date
  createdAt: string | Date
  now?: Date
}): CallReminderKind[] {
  const scheduled = new Date(input.scheduledAt).getTime()
  const created = new Date(input.createdAt).getTime()
  const now = (input.now ?? new Date()).getTime()
  if (Number.isNaN(scheduled) || Number.isNaN(created) || scheduled <= now) return []

  const kinds: CallReminderKind[] = []
  if (scheduled - now <= CALL_REMINDER_HORIZON_MS && scheduled - created >= CALL_REMINDER_HORIZON_MS) kinds.push('d3')
  if (scheduled - now <= DAY_MS && scheduled - created >= DAY_MS) kinds.push('h24')
  if (scheduled - now <= HOUR_MS) kinds.push('h1')
  return kinds
}

const REMINDER_LABEL: Record<CallReminderKind, string> = {
  d3: 'in 3 days',
  h24: 'in about 24 hours',
  h1: 'in about an hour',
}

type CallRow = {
  id: string
  user_id: string
  title: string
  scheduled_at: string
  created_at: string
  duration_minutes: number | string
  location: string | null
  client_id: string | null
}

export const callRemindersJob: Job = {
  kind: 'call.reminder',

  async findDue(admin) {
    const now = new Date()
    const horizon = new Date(now.getTime() + CALL_REMINDER_HORIZON_MS).toISOString()

    const { data, error } = await admin
      .from('calls')
      .select('id, user_id, title, scheduled_at, created_at, duration_minutes, location, client_id')
      .eq('status', 'scheduled')
      .gt('scheduled_at', now.toISOString())
      .lte('scheduled_at', horizon)

    if (error) throw new Error(`load upcoming calls: ${error.message}`)

    const rows = (data ?? []) as CallRow[]
    if (rows.length === 0) return []

    // Users who turned off call reminders (or all lead times) are skipped.
    const prefs = await loadAutomationPrefs(admin, [...new Set(rows.map((r) => r.user_id))])
    const enabled = rows.filter((row) => {
      const p = prefs.get(row.user_id)
      return p?.callReminders !== false && (p?.callReminder3d === true || p?.callReminderDay !== false || p?.callReminderHour !== false)
    })
    if (enabled.length === 0) return []

    const clientIds = [...new Set(enabled.map((r) => r.client_id).filter((id): id is string => Boolean(id)))]
    const { data: clients } = clientIds.length
      ? await admin.from('clients').select('id, name').in('id', clientIds)
      : { data: [] }
    const clientNameById = new Map<string, string>()
    for (const client of (clients ?? []) as { id: string; name: string }[]) {
      clientNameById.set(client.id, client.name)
    }

    const items: DueItem[] = []
    for (const row of enabled) {
      const userPrefs = prefs.get(row.user_id)
      const allowed = new Set<CallReminderKind>()
      if (userPrefs?.callReminder3d === true) allowed.add('d3')
      if (userPrefs?.callReminderDay !== false) allowed.add('h24')
      if (userPrefs?.callReminderHour !== false) allowed.add('h1')

      for (const kind of callReminderKinds({
        scheduledAt: row.scheduled_at,
        createdAt: row.created_at,
        now,
      })) {
        if (!allowed.has(kind)) continue
        const clientName = row.client_id ? clientNameById.get(row.client_id) : undefined
        items.push({
          userId: row.user_id,
          periodKey: `${row.id}:${kind}`,
          payload: {
            callId: row.id,
            kind,
            title: row.title,
            when: callWhen(row.scheduled_at, Number(row.duration_minutes) || 0),
            clientName: clientName ?? null,
            location: row.location,
          },
        })
      }
    }
    return items
  },

  async handle({ admin, item }) {
    const p = item.payload as {
      callId: string
      kind: CallReminderKind
      title: string
      when: string
      clientName: string | null
      location: string | null
    }

    const result = await createNotification(admin, {
      userId: item.userId,
      kind: 'call.reminder',
      title: `Call ${REMINDER_LABEL[p.kind]}: ${p.title}`,
      body: [p.when, p.clientName ? `with ${p.clientName}` : null, p.location]
        .filter(Boolean)
        .join(' · '),
      href: '/focus',
      dedupeKey: `call.reminder:${p.callId}:${p.kind}`,
    })
    if (!result.ok) throw new Error(`notification: ${result.error}`)
  },
}
