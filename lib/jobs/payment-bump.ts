// Payment bump: a pre-due nudge to the client. N days after an invoice is
// sent (the freelancer's `paymentBumpDays` setting), if it is still unpaid and
// not yet overdue, the client gets a reminder email plus a portal
// announcement. The overdue ladder takes over once the due date passes, so a
// bump never fires on an already-late invoice.
//
// Fires once per invoice (`{id}:bump` period key). Exactly-once follows the
// runner contract: the freelancer notification is the dedupe marker, written
// before the email so a retry cannot double-send.

import type { DueItem, Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { fetchInvoiceSnapshot } from '@/lib/invoice'
import { renderBumpEmail } from '@/lib/reminder-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { isEmail } from '@/lib/validation'
import { manilaToday, money } from '@/lib/format'
import { siteUrl } from '@/lib/site'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { logError } from '@/lib/log'

const DAY_MS = 24 * 60 * 60 * 1000
const MANILA_OFFSET = '+08:00'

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
  sent_at: string | null
  sent_to: string | null
  issue_date: string | null
  public_token: string | null
  client_id: string | null
}

// When the invoice went out. `sent_at` is set by the email path; invoices
// marked-as-sent fall back to the issue date (a Manila calendar day).
function sentEpoch(meta: InvoiceMeta): number | null {
  if (meta.sent_at) {
    const t = Date.parse(meta.sent_at)
    if (!Number.isNaN(t)) return t
  }
  if (meta.issue_date) {
    const t = Date.parse(`${meta.issue_date}T00:00:00${MANILA_OFFSET}`)
    if (!Number.isNaN(t)) return t
  }
  return null
}

// A bump fires once `days` have passed since sending, but never on an already
// overdue invoice — the overdue ladder owns reminders from that point.
export function bumpReady(input: {
  sentAt: number | null
  dueDate: string | null
  today: string
  days: number
  now: number
}): boolean {
  if (input.sentAt === null) return false
  if (input.dueDate && input.dueDate < input.today) return false
  return input.now >= input.sentAt + input.days * DAY_MS
}

export const paymentBumpJob: Job = {
  kind: 'invoice.bump',

  async findDue(admin) {
    const today = manilaToday()
    const now = Date.now()

    const { data, error } = await admin
      .from('invoice_balances')
      .select('id, user_id, client_id, number, client_name, due_date, balance, currency')
      .eq('base_status', 'sent')
      .gt('balance', 0)

    if (error) throw new Error(`load bump candidates: ${error.message}`)

    const rows = (data ?? []) as BalanceRow[]
    if (rows.length === 0) return []

    const prefs = await loadAutomationPrefs(admin, [...new Set(rows.map((r) => r.user_id))])
    const enabled = rows.filter((row) => {
      const p = prefs.get(row.user_id)
      return p?.paymentBump === true && p.paymentBumpDays > 0
    })
    if (enabled.length === 0) return []

    const ids = enabled.map((row) => row.id)
    const [{ data: metas }, { data: clients }] = await Promise.all([
      admin
        .from('invoices')
        .select('id, sent_at, sent_to, issue_date, public_token, client_id')
        .in('id', ids),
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
      const p = prefs.get(row.user_id)!
      const meta = metaById.get(row.id)
      const sentAt = meta ? sentEpoch(meta) : null
      if (!bumpReady({ sentAt, dueDate: row.due_date, today, days: p.paymentBumpDays, now })) continue

      items.push({
        userId: row.user_id,
        periodKey: `${row.id}:bump`,
        payload: {
          invoiceId: row.id,
          number: row.number,
          clientName: row.client_name,
          balance: Number(row.balance),
          currency: row.currency ?? 'PHP',
          dueDate: row.due_date,
          daysSinceSent: Math.floor((now - sentAt!) / DAY_MS),
          publicToken: meta?.public_token ?? null,
          sentTo: meta?.sent_to ?? null,
          clientId: meta?.client_id ?? row.client_id,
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
      balance: number
      currency: string | null
      dueDate: string | null
      daysSinceSent: number
      publicToken: string | null
      sentTo: string | null
      clientId: string | null
      clientEmail: string | null
    }

    // Notification first: it is the idempotency marker. `inserted: false`
    // means an earlier attempt already got this far — nothing is re-sent.
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.bump',
      title: `Payment reminder sent for ${p.number}`,
      body: `${money(p.balance, p.currency ?? undefined)} still unpaid${p.clientName ? ` from ${p.clientName}` : ''} — we nudged them ${p.daysSinceSent} day${p.daysSinceSent === 1 ? '' : 's'} after sending.`,
      href: `/invoices/${p.invoiceId}`,
      dedupeKey: `invoice.bump:${p.invoiceId}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
    if (!note.inserted) return

    const snapshot = await fetchInvoiceSnapshot(admin, p.invoiceId, item.userId)
    if (!snapshot) throw new Error('invoice snapshot not found')

    const to = (p.sentTo ?? p.clientEmail ?? snapshot.client?.email ?? '').trim()
    const base = await siteUrl()
    const link = base && p.publicToken ? `${base}/i/${p.publicToken}` : null

    if (emailConfigured() && to && isEmail(to)) {
      const mail = renderBumpEmail({ snapshot, daysSinceSent: p.daysSinceSent, link })
      const result = await sendEmail({
        to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: snapshot.business.email ?? undefined,
      })
      if (!result.ok) {
        // Hand the dedupe key back so the retried run sends for real.
        if (note.id) await admin.from('notifications').delete().eq('id', note.id)
        throw new Error(`email: ${result.error}`)
      }
    }

    // Portal announcement is best-effort: the bump already counts as sent, so
    // a failure here is logged rather than failing the whole run.
    if (p.clientId) {
      const { error } = await admin.from('announcements').insert({
        user_id: item.userId,
        title: `Payment reminder — Invoice ${p.number}`,
        body:
          `Invoice ${p.number} for ${money(p.balance, p.currency ?? undefined)} is still unpaid.` +
          (link ? `\n\nPay online: ${link}` : ''),
        client_ids: [p.clientId],
      })
      if (error) logError('bump announcement failed', { invoiceId: p.invoiceId, error })
    }
  },
}
