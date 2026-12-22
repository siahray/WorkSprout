// Idle-time invoice draft: when a client's unbilled time has sat untouched
// for the user's configured number of hours (profiles.automation_prefs
// .autoInvoiceIdleHours, default 24), a draft invoice is created automatically.
// "Untouched" means no new finished entry — the newest entry's end_time is the
// clock. Logging fresh time resets the timer; a running timer (end_time null)
// never counts as idle because it isn't billable yet.
//
// Draft only — sending stays a human decision. Keys carry the Manila date:
// `idle:{clientId}:{oldestEntryId}:{date}` is stable across same-day cron
// retries, and a fresh key tomorrow means a deleted draft (which releases its
// entries) can be regenerated rather than blocked forever by the done-run.
//
// Fixed-price projects are excluded — their fee bills once, ever, through the
// project-completion path.

import type { DueItem, Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { bucketEntriesByProject, hourlyLines, profileTaxes, type EntryWithProject } from '@/lib/automations/shared'

const ENTRY_SELECT =
  'user_id, id, duration_minutes, billable, invoice_id, end_time, created_at, task:tasks(project:projects(id, name, client_id, hourly_rate, fixed_rate, deleted_at))'

type IdleEntry = EntryWithProject & {
  user_id: string
  end_time: string | null
  created_at: string | null
}

function entryActivityIso(entry: IdleEntry): number {
  const stamp = entry.end_time ?? entry.created_at
  const ms = stamp ? Date.parse(stamp) : NaN
  return Number.isNaN(ms) ? 0 : ms
}

// The dedupe key's stable suffix — the oldest entry in the batch identifies
// this exact pile of unbilled time.
function batchKey(entryIds: string[]): string {
  return [...entryIds].sort()[0] ?? 'empty'
}

export const invoiceIdleJob: Job = {
  kind: 'invoice.idle',

  async findDue(admin) {
    const { data: profiles, error: profileError } = await admin
      .from('profiles')
      .select('id, automation_prefs')
    if (profileError) throw new Error(`load automation prefs: ${profileError.message}`)

    // Which users have idle drafting on, and how long the silence must be.
    const idleUsers = new Map<string, { hours: number; dueDays: number }>()
    for (const profile of (profiles ?? []) as { id: string; automation_prefs: unknown }[]) {
      const prefs = parseAutomationPrefs(profile.automation_prefs)
      if (prefs.autoInvoiceIdle) {
        idleUsers.set(profile.id, { hours: prefs.autoInvoiceIdleHours, dueDays: prefs.invoiceDueDays })
      }
    }
    if (idleUsers.size === 0) return []

    const { data: rows, error } = await admin
      .from('time_entries')
      .select(ENTRY_SELECT)
      .in('user_id', [...idleUsers.keys()])
      .eq('billable', true)
      .is('invoice_id', null)
      .not('end_time', 'is', null)
    if (error) throw new Error(`load unbilled entries: ${error.message}`)

    // Group per (user, client); fixed-price projects stay out — their fee
    // bills once through the project-final path.
    const byClient = new Map<
      string,
      { userId: string; clientId: string; entryIds: string[]; latestActivity: number }
    >()
    for (const entry of (rows ?? []) as unknown as IdleEntry[]) {
      const setting = idleUsers.get(entry.user_id)
      if (!setting) continue
      for (const bucket of bucketEntriesByProject([entry])) {
        if (bucket.fixedRate > 0) continue
        const key = `${entry.user_id}:${bucket.clientId}`
        const group = byClient.get(key) ?? {
          userId: entry.user_id,
          clientId: bucket.clientId,
          entryIds: [],
          latestActivity: 0,
        }
        group.entryIds.push(entry.id)
        group.latestActivity = Math.max(group.latestActivity, entryActivityIso(entry))
        byClient.set(key, group)
      }
    }

    const now = Date.now()
    const today = manilaToday()
    const items: DueItem[] = []
    for (const group of byClient.values()) {
      const setting = idleUsers.get(group.userId)
      if (!setting || group.latestActivity === 0) continue
      if (now - group.latestActivity < setting.hours * 60 * 60 * 1000) continue
      items.push({
        userId: group.userId,
        periodKey: `idle:${group.clientId}:${batchKey(group.entryIds)}:${today}`,
        payload: {
          clientId: group.clientId,
          entryIds: group.entryIds,
          idleHours: setting.hours,
          dueDays: setting.dueDays,
        },
      })
    }
    return items
  },

  async handle({ admin, item }) {
    const p = item.payload as { clientId: string; entryIds: string[]; idleHours?: number; dueDays?: number }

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

    // The batch may have shrunk since findDue — key on what actually bills,
    // with the same date suffix findDue used so the two dedupe layers agree.
    const period = `idle:${p.clientId}:${batchKey(linkedEntryIds)}:${manilaToday()}`

    const today = manilaToday()
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + (p.dueDays ?? 14) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: p.clientId,
      issueDate: today,
      dueDate: due,
      notes: `Automatic draft (idle ${p.idleHours ?? 24}h) — unbilled time. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items,
      linkedEntryIds,
      automationPeriod: period,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)
    if (draft.duplicate) return

    const { data: client } = await admin.from('clients').select('name').eq('id', p.clientId).maybeSingle()
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Draft invoice ${draft.number} ready`,
      body: `Unbilled time for ${client?.name ?? 'a client'} sat idle for ${p.idleHours ?? 24}h and was drafted — review and send it when ready.`,
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
