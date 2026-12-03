// Weekly draft invoice: every Friday (Manila), billable uninvoiced time is
// grouped per client and drafted as an invoice. Draft only — sending stays a
// human decision, and the automation_period key means a retried run can never
// produce a second invoice for the same client-week.
//
// Fixed-price projects are excluded here: their fee bills once, ever, through
// the project-completion path — billing it weekly would double-charge.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { bucketEntriesByProject, hourlyLines, isoWeekKey, profileTaxes, type EntryWithProject } from '@/lib/automations/shared'

// Friday in Manila — the draft lands at the end of the working week.
const DRAFT_WEEKDAY = 5
const DUE_DAYS = 14

const ENTRY_SELECT =
  'user_id, id, duration_minutes, billable, invoice_id, task:tasks(project:projects(id, name, client_id, hourly_rate, fixed_rate))'

function manilaWeekday(): number {
  // getUTCDay on the +8h-shifted instant gives the Manila weekday.
  return new Date(Date.now() + 8 * 60 * 60 * 1000).getUTCDay()
}

// shortcut: a failed Friday run is not retried until the next Friday. The
// entries stay unbilled and the next weekly draft picks them up, so nothing is
// lost — just deferred a week. Widen the window if that delay ever bites.

export const weeklyInvoiceJob: Job = {
  kind: 'invoice.weekly',

  async findDue(admin) {
    if (manilaWeekday() !== DRAFT_WEEKDAY) return []

    const { data: rows, error } = await admin
      .from('time_entries')
      .select(ENTRY_SELECT)
      .eq('billable', true)
      .is('invoice_id', null)
      .not('end_time', 'is', null)

    if (error) throw new Error(`load unbilled entries: ${error.message}`)

    // Group per (user, client); fixed-price projects stay out of the weekly
    // draft entirely — their fee bills once through the project-final path.
    const byClient = new Map<string, { userId: string; clientId: string; entryIds: string[] }>()
    for (const entry of (rows ?? []) as unknown as (EntryWithProject & { user_id: string })[]) {
      for (const bucket of bucketEntriesByProject([entry])) {
        if (bucket.fixedRate > 0) continue
        const key = `${entry.user_id}:${bucket.clientId}`
        const group = byClient.get(key) ?? { userId: entry.user_id, clientId: bucket.clientId, entryIds: [] }
        group.entryIds.push(entry.id)
        byClient.set(key, group)
      }
    }

    const week = isoWeekKey(manilaToday())
    return [...byClient.values()].map((group) => ({
      userId: group.userId,
      periodKey: `weekly:${week}:${group.clientId}`,
      payload: { clientId: group.clientId, entryIds: group.entryIds, week },
    }))
  },

  async handle({ admin, item }) {
    const p = item.payload as { clientId: string; entryIds: string[]; week: string }

    // Re-validate at handle time: entries may have been invoiced or deleted
    // between findDue and now.
    const { data: entries, error } = await admin
      .from('time_entries')
      .select(ENTRY_SELECT)
      .in('id', p.entryIds)
      .eq('user_id', item.userId)
      .eq('billable', true)
      .is('invoice_id', null)
      .not('end_time', 'is', null)
    if (error) throw new Error(`reload entries: ${error.message}`)

    const buckets = bucketEntriesByProject((entries ?? []) as unknown as EntryWithProject[]).filter(
      (b) => b.fixedRate <= 0,
    )
    const { items, linkedEntryIds } = hourlyLines(buckets)
    if (items.length === 0) return

    const today = manilaToday()
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + DUE_DAYS * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: p.clientId,
      issueDate: today,
      dueDate: due,
      notes: `Weekly draft — unbilled time, week of ${p.week}. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items,
      linkedEntryIds,
      automationPeriod: `weekly:${p.week}:${p.clientId}`,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)
    if (draft.duplicate) return

    const { data: client } = await admin.from('clients').select('name').eq('id', p.clientId).maybeSingle()
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Draft invoice ${draft.number} ready`,
      body: `Unbilled time for ${client?.name ?? 'a client'} was drafted — review and send it when ready.`,
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
