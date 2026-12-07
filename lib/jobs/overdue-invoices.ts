// Overdue invoice ladder: a client-facing reminder email at 3, 7 and 14 days
// past due, plus an in-app notification to the freelancer each time.
//
// `overdueStep` picks the strongest threshold already reached, so an invoice
// first seen 10 days late gets one "week overdue" email, not three at once.
// Each step has its own period key, so a step fires exactly once per invoice.

import type { DueItem, Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { fetchInvoiceSnapshot } from '@/lib/invoice'
import { renderOverdueEmail } from '@/lib/reminder-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { isEmail } from '@/lib/validation'
import { manilaToday, money } from '@/lib/format'
import { siteUrl } from '@/lib/site'
import { loadAutomationPrefs } from '@/lib/automation-prefs'

export const OVERDUE_STEPS = [3, 7, 14] as const

const DAY_MS = 24 * 60 * 60 * 1000
// Widest reminder day a user can configure — the query scans this far back and
// each user's own steps decide what actually fires.
const MAX_REMINDER_DAYS = 90

export { manilaToday }

export function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`)
  const to = Date.parse(`${toDate}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to)) return 0
  return Math.round((to - from) / DAY_MS)
}

// The largest ladder step reached, or null when the invoice is not yet 3 days
// overdue. Steps are claimed per invoice, so returning the max is what stops
// a late-discovered invoice from firing every step in one run.
export function overdueStep(daysOverdue: number, steps: readonly number[] = OVERDUE_STEPS): number | null {
  let step: number | null = null
  for (const candidate of steps) {
    if (daysOverdue >= candidate) step = candidate
  }
  return step
}

type BalanceRow = {
  id: string
  user_id: string
  client_id: string
  number: string
  client_name: string | null
  due_date: string | null
  balance: number | string
  currency: string | null
}

type InvoiceMeta = {
  public_token: string | null
  sent_to: string | null
  client_id: string | null
}

export const overdueInvoicesJob: Job = {
  kind: 'invoice.overdue',

  async findDue(admin) {
    const today = manilaToday()
    // Scan back as far as the widest configurable reminder step; each user's
    // own overdueReminderDays decide which invoices actually produce a step.
    const earliest = new Date(Date.parse(`${today}T00:00:00Z`) - MAX_REMINDER_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10)

    const { data, error } = await admin
      .from('invoice_balances')
      .select('id, user_id, client_id, number, client_name, due_date, balance, currency')
      .eq('base_status', 'sent')
      .not('due_date', 'is', null)
      .lte('due_date', earliest)
      .gt('balance', 0)

    if (error) throw new Error(`load overdue invoices: ${error.message}`)

    const rows = (data ?? []) as BalanceRow[]
    if (rows.length === 0) return []

    // Users who turned off overdue reminders are skipped entirely.
    const prefs = await loadAutomationPrefs(admin, [...new Set(rows.map((r) => r.user_id))])
    const enabled = rows.filter((row) => {
      const userPrefs = prefs.get(row.user_id)
      return userPrefs?.overdueReminders !== false && (userPrefs?.overdueReminderDays.length ?? 0) > 0
    })
    if (enabled.length === 0) return []

    // The public link and recipient live on invoices/clients, not the view.
    const ids = enabled.map((row) => row.id)
    const [{ data: metas }, { data: clients }] = await Promise.all([
      admin.from('invoices').select('id, public_token, sent_to, client_id').in('id', ids),
      admin
        .from('clients')
        .select('id, email')
        .in('id', [...new Set(enabled.map((r) => r.client_id).filter(Boolean))] as string[]),
    ])

    const metaById = new Map<string, InvoiceMeta>()
    for (const meta of (metas ?? []) as (InvoiceMeta & { id: string })[]) {
      metaById.set(meta.id, meta)
    }
    const clientEmailById = new Map<string, string>()
    for (const client of (clients ?? []) as { id: string; email: string | null }[]) {
      if (client.email) clientEmailById.set(client.id, client.email)
    }

    const items: DueItem[] = []
    for (const row of enabled) {
      const days = daysBetween(row.due_date!, today)
      const steps = prefs.get(row.user_id)?.overdueReminderDays ?? [...OVERDUE_STEPS]
      const step = overdueStep(days, steps)
      if (step === null) continue
      const meta = metaById.get(row.id)
      items.push({
        userId: row.user_id,
        periodKey: `${row.id}:d${step}`,
        payload: {
          invoiceId: row.id,
          number: row.number,
          clientName: row.client_name,
          dueDate: row.due_date,
          days,
          step,
          balance: Number(row.balance),
          currency: row.currency ?? 'PHP',
          publicToken: meta?.public_token ?? null,
          sentTo: meta?.sent_to ?? null,
          clientEmail: meta?.client_id ? (clientEmailById.get(meta.client_id) ?? null) : null,
        },
      })
    }
    return items
  },

  async handle({ admin, item }) {
    const p = item.payload as {
      invoiceId: string
      number: string
      clientName: string | null
      dueDate: string | null
      days: number
      step: number
      balance: number
      currency: string | null
      publicToken: string | null
      sentTo: string | null
      clientEmail: string | null
    }

    // Notification first: it is the idempotency marker for the whole unit of
    // work. `inserted: false` means an earlier attempt already got this far —
    // the email below is not sent again.
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.overdue',
      title: `Invoice ${p.number} is ${p.days} days overdue`,
      body: `${money(p.balance, p.currency ?? undefined)} still due${p.clientName ? ` from ${p.clientName}` : ''} — follow up or send a reminder.`,
      href: `/invoices/${p.invoiceId}`,
      dedupeKey: `invoice.overdue:${p.invoiceId}:d${p.step}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
    if (!note.inserted) return

    const snapshot = await fetchInvoiceSnapshot(admin, p.invoiceId, item.userId)
    if (!snapshot) throw new Error('invoice snapshot not found')

    const to = (p.sentTo ?? p.clientEmail ?? snapshot.client?.email ?? '').trim()
    if (!emailConfigured() || !to || !isEmail(to)) return

    const base = await siteUrl()
    const link = base && p.publicToken ? `${base}/i/${p.publicToken}` : null
    const mail = renderOverdueEmail({
      snapshot,
      daysOverdue: p.days,
      link,
    })

    const result = await sendEmail({
      to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      replyTo: snapshot.business.email ?? undefined,
    })

    if (!result.ok) {
      // Hand the dedupe key back so the retried run sends the email for real.
      if (note.id) await admin.from('notifications').delete().eq('id', note.id)
      throw new Error(`email: ${result.error}`)
    }
  },
}
