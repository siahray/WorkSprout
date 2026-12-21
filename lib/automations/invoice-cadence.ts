// Automatic draft invoice: each user's chosen cadence (profiles.invoice_cadence)
// decides which Manila days bill their unbilled time — grouped per client and
// drafted as an invoice. Draft only — sending stays a human decision, and the
// automation_period key means a retried run can never produce a second invoice
// for the same client-period.
//
// Fixed-price projects are excluded here: their fee bills once, ever, through
// the project-completion path — billing it on a cadence would double-charge.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { CADENCE_LABELS, invoiceCadencePeriod, isInvoiceCadenceDue, type InvoiceCadence } from '@/lib/automations/cadence'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { bucketEntriesByProject, hourlyLines, profileTaxes, type EntryWithProject } from '@/lib/automations/shared'

const DUE_DAYS = 14

const ENTRY_SELECT =
  'user_id, id, duration_minutes, billable, invoice_id, task:tasks(project:projects(id, name, client_id, hourly_rate, fixed_rate, deleted_at))'

type ProfileRow = { id: string; automation_prefs: unknown }

// A failed run is not retried until the next scheduled day. The entries stay
// unbilled and the next draft picks them up, so nothing is lost — just deferred.

export const invoiceCadenceJob: Job = {
  kind: 'invoice.cadence',

  async findDue(admin) {
    const today = manilaToday()

    const { data: profiles, error: profileError } = await admin
      .from('profiles')
      .select('id, automation_prefs')
    if (profileError) throw new Error(`load cadences: ${profileError.message}`)

    // Which users are due today, and the period key their drafts dedupe on.
    const due = new Map<string, { cadence: InvoiceCadence; period: string; dueDays: number }>()
    for (const profile of (profiles ?? []) as ProfileRow[]) {
      const prefs = parseAutomationPrefs(profile.automation_prefs)
      if (isInvoiceCadenceDue(prefs.invoiceCadence, today)) {
        due.set(profile.id, {
          cadence: prefs.invoiceCadence,
          period: invoiceCadencePeriod(prefs.invoiceCadence, today),
          dueDays: prefs.invoiceDueDays,
        })
      }
    }
    if (due.size === 0) return []

    const { data: rows, error } = await admin
      .from('time_entries')
      .select(ENTRY_SELECT)
      .in('user_id', [...due.keys()])
      .eq('billable', true)
      .is('invoice_id', null)
      .not('end_time', 'is', null)

    if (error) throw new Error(`load unbilled entries: ${error.message}`)

    // Group per (user, client); fixed-price projects stay out of the cadence
    // draft entirely — their fee bills once through the project-final path.
    const byClient = new Map<
      string,
      { userId: string; clientId: string; entryIds: string[]; cadence: InvoiceCadence; period: string; dueDays: number }
    >()
    for (const entry of (rows ?? []) as unknown as (EntryWithProject & { user_id: string })[]) {
      const schedule = due.get(entry.user_id)
      if (!schedule) continue
      for (const bucket of bucketEntriesByProject([entry])) {
        if (bucket.fixedRate > 0) continue
        const key = `${entry.user_id}:${bucket.clientId}`
        const group = byClient.get(key) ?? {
          userId: entry.user_id,
          clientId: bucket.clientId,
          entryIds: [],
          cadence: schedule.cadence,
          period: schedule.period,
          dueDays: schedule.dueDays,
        }
        group.entryIds.push(entry.id)
        byClient.set(key, group)
      }
    }

    return [...byClient.values()].map((group) => ({
      userId: group.userId,
      periodKey: `${group.cadence}:${group.period}:${group.clientId}`,
      payload: {
        clientId: group.clientId,
        entryIds: group.entryIds,
        period: group.period,
        cadence: group.cadence,
        dueDays: group.dueDays,
      },
    }))
  },

  async handle({ admin, item }) {
    const p = item.payload as {
      clientId: string
      entryIds: string[]
      period: string
      cadence: InvoiceCadence
      dueDays?: number
    }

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
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + (p.dueDays ?? DUE_DAYS) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const label = CADENCE_LABELS[p.cadence] ?? 'Scheduled'
    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: p.clientId,
      issueDate: today,
      dueDate: due,
      notes: `Automatic draft (${label.toLowerCase()}) — unbilled time, ${p.period}. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items,
      linkedEntryIds,
      automationPeriod: `${p.cadence}:${p.period}:${p.clientId}`,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)
    if (draft.duplicate) return

    const { data: client } = await admin.from('clients').select('name').eq('id', p.clientId).maybeSingle()
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Draft invoice ${draft.number} ready`,
      body: `Unbilled time for ${client?.name ?? 'a client'} was drafted (${label.toLowerCase()}) — review and send it when ready.`,
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
