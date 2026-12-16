// Project finished → draft final invoice. When every task in a project is
// done, a draft invoice is proposed — once per project, ever
// (automation_period = project-final:{id}). The project itself is never
// touched: no auto-archive, no status change.
//
// Fixed-price projects bill the remainder of their fixed_rate — progress
// invoices and manual bills already covered their shares — exactly once, and
// their tracked time never becomes an hourly line. Hourly projects need
// unbilled billable time before they get a draft.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft, type DraftInvoiceLine } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { bucketEntriesByProject, hourlyLines, profileTaxes, type EntryWithProject } from '@/lib/automations/shared'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { round2 } from '@/lib/tax'

const DUE_DAYS = 14

type ProjectRow = {
  id: string
  user_id: string
  client_id: string
  name: string
  status: string
  hourly_rate: number | string | null
  fixed_rate: number | string | null
  tasks: { id: string; status: string }[] | null
}

export const projectFinalJob: Job = {
  kind: 'invoice.project-final',

  async findDue(admin) {
    const { data: projects, error } = await admin
      .from('projects')
      .select('id, user_id, client_id, name, status, hourly_rate, fixed_rate, tasks(id, status)')
    if (error) throw new Error(`load projects: ${error.message}`)

    const finished = ((projects ?? []) as unknown as ProjectRow[]).filter((project) => {
      if (project.status === 'archived') return false
      const tasks = project.tasks ?? []
      return tasks.length > 0 && tasks.every((task) => task.status === 'done')
    })
    if (finished.length === 0) return []

    // Fixed-price projects bill their fee on completion whether or not time
    // was tracked. Hourly projects need unbilled, billable, finished time.
    const hourlyProjectIds = finished
      .filter((project) => Number(project.fixed_rate ?? 0) <= 0)
      .map((project) => project.id)
    const withTime = new Set<string>()
    if (hourlyProjectIds.length > 0) {
      const { data: entries, error: entriesError } = await admin
        .from('time_entries')
        .select('id, task:tasks!inner(project_id)')
        .eq('billable', true)
        .is('invoice_id', null)
        .not('end_time', 'is', null)
        .in('task.project_id', hourlyProjectIds)
      if (entriesError) throw new Error(`load project entries: ${entriesError.message}`)

      for (const entry of (entries ?? []) as unknown as { task: { project_id: string } | null }[]) {
        if (entry.task?.project_id) withTime.add(entry.task.project_id)
      }
    }

    const candidates = finished.filter(
      (project) => Number(project.fixed_rate ?? 0) > 0 || withTime.has(project.id),
    )
    if (candidates.length === 0) return []

    // Users who turned off project-final drafts are skipped entirely.
    const prefs = await loadAutomationPrefs(admin, [...new Set(candidates.map((p) => p.user_id))])

    return candidates
      .filter((project) => prefs.get(project.user_id)?.projectFinalInvoice !== false)
      .map((project) => ({
        userId: project.user_id,
        periodKey: `project-final:${project.id}`,
        payload: { projectId: project.id, dueDays: prefs.get(project.user_id)?.invoiceDueDays ?? DUE_DAYS },
      }))
  },

  async handle({ admin, item }) {
    const { projectId, dueDays } = item.payload as { projectId: string; dueDays?: number }

    const { data: project, error } = await admin
      .from('projects')
      .select('id, user_id, client_id, name, hourly_rate, fixed_rate')
      .eq('id', projectId)
      .eq('user_id', item.userId)
      .maybeSingle()
    if (error) throw new Error(`load project: ${error.message}`)
    if (!project) return

    const fixedRate = Number(project.fixed_rate ?? 0)
    const items: DraftInvoiceLine[] = []
    const linkedEntryIds: string[] = []

    if (fixedRate > 0) {
      // Bill only what's left of the fee: progress-billing drafts and manual
      // invoices on the project already covered their shares. Time on a fixed
      // project is never billed by the hour, so no fallback.
      const { data: prior, error: priorError } = await admin
        .from('invoices')
        .select('subtotal')
        .eq('project_id', projectId)
        .neq('status', 'void')
      if (priorError) throw new Error(`load prior invoices: ${priorError.message}`)
      const billed = ((prior ?? []) as { subtotal: number | string }[]).reduce(
        (sum, row) => sum + Number(row.subtotal ?? 0),
        0,
      )
      const remaining = round2(fixedRate - billed)
      if (remaining > 0) {
        items.push({
          description: `${project.name} — fixed price${billed > 0 ? ' — balance' : ''}`,
          quantity: 1,
          unit_rate: remaining,
        })
      }
    } else {
      const { data: entries, error: entriesError } = await admin
        .from('time_entries')
        .select(
          'id, duration_minutes, billable, invoice_id, task:tasks!inner(project:projects(id, name, client_id, hourly_rate, fixed_rate))',
        )
        .eq('billable', true)
        .is('invoice_id', null)
        .not('end_time', 'is', null)
        .eq('user_id', item.userId)
        .eq('task.project_id', projectId)
      if (entriesError) throw new Error(`load entries: ${entriesError.message}`)

      const rows = (entries ?? []) as unknown as EntryWithProject[]
      if (rows.length === 0) return

      const { items: hourly, linkedEntryIds: linked } = hourlyLines(
        bucketEntriesByProject(rows).map((bucket) => ({
          ...bucket,
          hourlyRate: Number(project.hourly_rate ?? bucket.hourlyRate),
        })),
      )
      items.push(...hourly)
      linkedEntryIds.push(...linked)
    }

    if (items.length === 0) return

    const today = manilaToday()
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + (dueDays ?? DUE_DAYS) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: project.client_id as string,
      projectId,
      issueDate: today,
      dueDate: due,
      notes: `Final invoice — ${project.name} is complete. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items,
      linkedEntryIds,
      automationPeriod: `project-final:${projectId}`,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)
    if (draft.duplicate) return

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Final draft invoice ${draft.number} for ${project.name}`,
      body: 'All tasks are done — review the draft and send it when ready.',
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
