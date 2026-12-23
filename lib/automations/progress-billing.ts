// Phase progress billing: fixed-price projects bill an equal share of their
// fixed_rate each time a phase completes — draft only, once per phase ever
// (automation_period = progress:{projectId}:{phaseId}).
//
// The share is capped by what's left of the fee: billed = every non-void
// invoice on the project (progress drafts, manual invoices, the final bill),
// so the job can never over-bill the fixed price. Whatever remains when the
// last task finishes — rounding residue, phases that never got tasks — is
// picked up by the project-completion job's remainder logic.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { profileTaxes } from '@/lib/automations/shared'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { round2 } from '@/lib/tax'

const DUE_DAYS = 14

type PhaseRow = { id: string; tasks: { id: string; status: string }[] | null }
type ProjectRow = {
  id: string
  user_id: string
  client_id: string
  name: string
  fixed_rate: number | string | null
  status: string
  phases: PhaseRow[] | null
}

function phaseComplete(phase: PhaseRow): boolean {
  const tasks = phase.tasks ?? []
  return tasks.length > 0 && tasks.every((task) => task.status === 'done')
}

// Subtotal already invoiced against the project — drafts count, since a
// draft is billing intent; deleting it releases the amount again.
async function billedSubtotal(
  admin: Parameters<Job['findDue']>[0],
  projectId: string,
): Promise<number> {
  const { data, error } = await admin
    .from('invoices')
    .select('subtotal')
    .eq('project_id', projectId)
    .neq('status', 'void')
  if (error) throw new Error(`load billed subtotal: ${error.message}`)
  return ((data ?? []) as { subtotal: number | string }[]).reduce(
    (sum, row) => sum + Number(row.subtotal ?? 0),
    0,
  )
}

export const progressBillingJob: Job = {
  kind: 'invoice.progress',

  async findDue(admin) {
    const { data: projects, error } = await admin
      .from('projects')
      .select('id, user_id, client_id, name, fixed_rate, status, phases(id, tasks(id, status))')
      .is('deleted_at', null)
      .neq('status', 'archived')
      .gt('fixed_rate', 0)
    if (error) throw new Error(`load projects: ${error.message}`)

    const candidates = ((projects ?? []) as unknown as ProjectRow[]).filter((project) =>
      (project.phases ?? []).some(phaseComplete),
    )
    if (candidates.length === 0) return []

    const prefs = await loadAutomationPrefs(admin, [...new Set(candidates.map((p) => p.user_id))])
    const enabled = candidates.filter((p) => prefs.get(p.user_id)?.progressBilling !== false)
    if (enabled.length === 0) return []

    // Which phases already produced a progress invoice.
    const projectIds = enabled.map((p) => p.id)
    const { data: prior, error: priorError } = await admin
      .from('invoices')
      .select('project_id, automation_period')
      .in('project_id', projectIds)
      .like('automation_period', 'progress:%')
    if (priorError) throw new Error(`load progress invoices: ${priorError.message}`)

    const billedPeriods = new Set<string>()
    for (const row of (prior ?? []) as { automation_period: string }[]) {
      billedPeriods.add(row.automation_period)
    }

    const items = []
    for (const project of enabled) {
      const dueDays = prefs.get(project.user_id)?.invoiceDueDays ?? DUE_DAYS
      for (const phase of project.phases ?? []) {
        if (!phaseComplete(phase)) continue
        if (billedPeriods.has(`progress:${project.id}:${phase.id}`)) continue
        items.push({
          userId: project.user_id,
          periodKey: `progress:${project.id}:${phase.id}`,
          payload: { projectId: project.id, phaseId: phase.id, dueDays },
        })
      }
    }
    return items
  },

  async handle({ admin, item }) {
    const { projectId, phaseId, dueDays } = item.payload as {
      projectId: string
      phaseId: string
      dueDays?: number
    }

    const { data: project, error } = await admin
      .from('projects')
      .select('id, user_id, client_id, name, fixed_rate, status, phases(id, tasks(id, status))')
      .eq('id', projectId)
      .eq('user_id', item.userId)
      .maybeSingle()
    if (error) throw new Error(`load project: ${error.message}`)
    if (!project || project.status === 'archived') return

    const row = project as unknown as ProjectRow
    const phases = row.phases ?? []
    const phase = phases.find((p) => p.id === phaseId)
    if (!phase || !phaseComplete(phase)) return // reopened or deleted since findDue

    const fixedRate = Number(row.fixed_rate ?? 0)
    const totalPhases = phases.length
    if (fixedRate <= 0 || totalPhases === 0) return

    const donePhases = phases.filter(phaseComplete).length
    const share = round2(fixedRate / totalPhases)
    const remaining = round2(fixedRate - (await billedSubtotal(admin, projectId)))
    const amount = round2(Math.min(share, remaining))
    if (amount <= 0) return // fee already covered — nothing left to bill

    const today = manilaToday()
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + (dueDays ?? DUE_DAYS) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: row.client_id,
      projectId,
      issueDate: today,
      dueDate: due,
      notes: `Progress billing — ${donePhases} of ${totalPhases} phases complete on ${row.name}. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items: [
        {
          description: `${row.name} — progress billing (${donePhases} of ${totalPhases} phases)`,
          quantity: 1,
          unit_rate: amount,
        },
      ],
      automationPeriod: `progress:${projectId}:${phaseId}`,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)
    if (draft.duplicate) return

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Progress draft ${draft.number} for ${row.name}`,
      body: `${donePhases} of ${totalPhases} phases complete — review the draft and send it when ready.`,
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
