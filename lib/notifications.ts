// In-app notifications: the bell feed. Written server-side only — by the
// payment-claim trigger in Postgres and by the cron jobs in lib/jobs — and
// read through RLS like everything else the user owns.
//
// `dedupeKey` is what makes a retried cron run safe: the unique index on
// (user_id, kind, dedupe_key) turns a second insert into a no-op, reported
// here as `inserted: false` so the caller can skip side effects (like email)
// that must not happen twice.

import type { SupabaseClient } from '@supabase/supabase-js'

export type NotificationInput = {
  userId: string
  kind: string
  title: string
  body?: string | null
  href?: string | null
  dedupeKey?: string | null
}

export type NotificationResult =
  | { ok: true; id: string | null; inserted: boolean }
  | { ok: false; error: string }

// The kinds the app actually writes, grouped for the settings toggles. Kinds
// are matched by prefix so a new "invoice.*" kind lands in the invoices group
// without a registry update. `quotation` (no separator) also catches the
// legacy `quotation_inquiry`/`quotation_response` spellings.
export const NOTIFICATION_GROUPS = [
  {
    id: 'payments',
    label: 'Payment Claims',
    description: 'When a client submits a payment through an invoice link.',
    prefixes: ['payment.'],
  },
  {
    id: 'invoices',
    label: 'Invoices',
    description: 'Overdue reminders, recurring drafts, and cadence notices.',
    prefixes: ['invoice.'],
  },
  {
    id: 'calls',
    label: 'Calls',
    description: 'Incoming calls in the next 3 days, reminders, and follow-ups.',
    prefixes: ['call.'],
  },
  {
    id: 'tasks',
    label: 'Task Deadlines',
    description: 'Tasks due today, due soon, or overdue.',
    prefixes: ['task.'],
  },
  {
    id: 'quotations',
    label: 'Quotations',
    description: 'When a client responds to or asks about a quotation.',
    prefixes: ['quotation'],
  },
  {
    id: 'brief',
    label: 'Daily Brief',
    description: 'Your morning summary of the day ahead.',
    prefixes: ['daily.brief'],
  },
  {
    id: 'time',
    label: 'Time Tracking',
    description: 'Timer auto-stop notices.',
    prefixes: ['time.'],
  },
  {
    id: 'automation',
    label: 'Automation Problems',
    description: 'When a scheduled job fails — worth keeping on.',
    prefixes: ['automation.'],
  },
] as const

export type NotificationGroupId = (typeof NOTIFICATION_GROUPS)[number]['id']

export type NotificationPrefs = Partial<Record<NotificationGroupId, boolean>>

function groupForKind(kind: string) {
  return NOTIFICATION_GROUPS.find((g) => g.prefixes.some((p) => kind.startsWith(p)))
}

// True when the user muted this kind's group. Unknown kinds default to shown.
export function isNotificationMuted(prefs: unknown, kind: string): boolean {
  const group = groupForKind(kind)
  if (!group || !prefs || typeof prefs !== 'object') return false
  return (prefs as Record<string, unknown>)[group.id] === false
}

// Drops muted rows from a fetched page of notifications.
export function filterMutedNotifications<T extends { kind: string }>(rows: T[], prefs: unknown): T[] {
  return rows.filter((n) => !isNotificationMuted(prefs, n.kind))
}

export async function createNotification(
  db: SupabaseClient,
  input: NotificationInput,
): Promise<NotificationResult> {
  const { data, error } = await db
    .from('notifications')
    .insert({
      user_id: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      dedupe_key: input.dedupeKey ?? null,
    })
    .select('id')
    .single()

  if (error) {
    if (error.code === '23505') return { ok: true, id: null, inserted: false }
    return { ok: false, error: error.message }
  }
  return { ok: true, id: (data?.id as string | undefined) ?? null, inserted: true }
}
