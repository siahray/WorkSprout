import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { CountUpValue } from '@/components/ui/count-up'
import {
  AddPhaseForm,
  AddSubtaskForm,
  AddTaskForm,
  InlineRename,
  MoveItem,
  SubtaskStatusSelect,
  TaskStatusSelect,
} from '../task-controls'
import { StartTimer, RunningTimerCard, type ActiveTimer, type ProjectOption } from '@/app/(app)/time/timer-controls'
import { AttachmentSection } from '@/components/attachments/attachment-section'
import { DownPaymentDialog } from './downpayment-dialog'
import { ProjectLinks } from './project-links'
import type { ProjectLink } from '@/lib/project-links'
import { Collapsible } from '@/components/ui/collapsible'
import { PhaseCard } from '../phase-card'
import { RevisionPanel, type RevisionCommentRow, type RevisionRow } from './revision-panel'
import { decimalHours, formatDate, hoursFromMinutes, manilaToday, money } from '@/lib/format'
import { convertAmount, homeCurrency } from '@/lib/fx'
import { normalizeCurrency } from '@/lib/currency'
import { rateInclusions } from '@/lib/service-rates'
import { btnPrimary, btnSecondary, btnDanger, card, focus, menuItem, tableHead, th, rowHover } from '@/lib/ui'
import type { Attachment } from '@/lib/attachments'
import {
  deleteProject,
  duplicateProject,
  restoreDeletedProject,
  saveProjectAsTemplate,
} from '../actions'
import {
  deletePhase,
  deleteSubtask,
  deleteTask,
  movePhase,
  moveSubtask,
  moveTask,
  updatePhase,
  updateSubtask,
  updateTask,
} from '../structure-actions'
import { display } from '@/lib/fonts'

export const metadata: Metadata = {
  title: 'Project · WorkSprout',
}

type PhaseRow = { id: string; title: string; position: number; due_date: string | null }
type TaskRow = {
  id: string
  title: string
  status: string | null
  phase_id: string | null
  position: number
  due_date: string | null
}
type SubtaskRow = { id: string; title: string; status: string | null; parent_task_id: string; position: number }
type TimeRow = {
  id: string
  task_id: string
  start_time: string
  end_time: string | null
  paused_at: string | null
  duration_minutes: number | null
  billable: boolean
  invoice_id: string | null
}

function TaskItem({
  task,
  subtasks,
  projectId,
  isFirst,
  isLast,
}: {
  task: TaskRow
  subtasks: SubtaskRow[]
  projectId: string
  isFirst: boolean
  isLast: boolean
}) {
  const today = manilaToday()
  const overdue = Boolean(task.due_date && task.due_date < today && task.status !== 'done')

  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <TaskStatusSelect id={task.id} status={task.status ?? 'todo'} />
          <div className="min-w-0 flex-1">
            <InlineRename
              action={updateTask}
              id={task.id}
              value={task.title}
              label={`task ${task.title}`}
              className={
                task.status === 'done'
                  ? 'text-sm font-medium text-ink-3 line-through'
                  : 'text-sm font-medium'
              }
            />
            {task.due_date && (
              <p className={`mt-0.5 text-xs ${overdue ? 'font-medium text-danger' : 'text-ink-3'}`}>
                {overdue ? 'Overdue · ' : 'Due '}
                {formatDate(task.due_date)}
              </p>
            )}
          </div>
        </div>
        <span className="flex items-center gap-1.5">
          <MoveItem action={moveTask} id={task.id} direction="up" disabled={isFirst} label={task.title} />
          <MoveItem action={moveTask} id={task.id} direction="down" disabled={isLast} label={task.title} />
          <ConfirmAction
            action={deleteTask}
            id={task.id}
            message="Delete this task and all of its tracked time? The hours logged against it are deleted too — this can't be undone."
            className={`${btnDanger} px-2.5 py-1.5 text-xs`}
          >
            Delete
          </ConfirmAction>
        </span>
      </div>

      {subtasks.length > 0 && (
        <ul className="mt-2 space-y-1.5 border-l-2 border-line pl-4">
          {subtasks.map((subtask, subIndex) => (
            <li key={subtask.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <SubtaskStatusSelect id={subtask.id} status={subtask.status ?? 'todo'} />
                <div className="min-w-0 flex-1">
                  <InlineRename
                    action={updateSubtask}
                    id={subtask.id}
                    value={subtask.title}
                    label={`subtask ${subtask.title}`}
                    className={`text-sm ${subtask.status === 'done'
                      ? 'text-ink-3 line-through'
                      : 'text-ink-2'
                      }`}
                  />
                </div>
              </div>
              <span className="flex items-center gap-1.5">
                <MoveItem
                  action={moveSubtask}
                  id={subtask.id}
                  direction="up"
                  disabled={subIndex === 0}
                  label={subtask.title}
                />
                <MoveItem
                  action={moveSubtask}
                  id={subtask.id}
                  direction="down"
                  disabled={subIndex === subtasks.length - 1}
                  label={subtask.title}
                />
                <ConfirmAction
                  action={deleteSubtask}
                  id={subtask.id}
                  message="Delete this subtask? It's removed from the checklist — this can't be undone."
                  extra={{ project_id: projectId }}
                  className={`${btnDanger} px-2 py-1 text-xs`}
                >
                  Delete
                </ConfirmAction>
              </span>
            </li>
          ))}
        </ul>
      )}

      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-semibold text-sprout-deep">Add subtask</summary>
        <div className="mt-2">
          <AddSubtaskForm parentTaskId={task.id} projectId={projectId} />
        </div>
      </details>
    </li>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className={`${card} p-5`}>
      <p className="text-sm text-ink-2">{label}</p>
      <p className={`${display.className} mt-1 text-2xl font-extrabold tabular-nums`}>
        <CountUpValue value={value} />
      </p>
      {hint && <p className="mt-1 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const { data: rawProject } = await supabase
    .from('projects')
    .select('id, name, description, status, hourly_rate, fixed_rate, revisions_included, inclusions, service_rate_id, deleted_at, client:clients(id, name, currency), service_rate:service_rates(unit, unit_rate)')
    .eq('id', id)
    .maybeSingle()

  const project = rawProject as unknown as
    | {
      id: string
      name: string
      description: string | null
      status: string | null
      hourly_rate: number | string | null
      fixed_rate: number | string | null
      revisions_included: number | null
      inclusions: unknown
      service_rate_id: string | null
      client: { id: string; name: string; currency: string | null } | null
      service_rate: { unit: string | null; unit_rate: number | string | null } | null
    }
    | null

  if (!project) notFound()
  const isDeleted = Boolean((rawProject as { deleted_at?: string | null } | null)?.deleted_at)

  const [phasesRes, tasksRes, subtasksRes, invoicesRes, attachmentsRes, activeRes, revisionsRes, downPaymentRes, linksRes] =
    await Promise.all([
    supabase
      .from('phases')
      .select('id, title, position, due_date')
      .eq('project_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('tasks')
      .select('id, title, status, phase_id, position, due_date')
      .eq('project_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('subtasks')
      .select('id, title, status, parent_task_id, position')
      .eq('project_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('invoice_balances')
      .select('id, number, status, total, balance, currency, issue_date')
      .eq('project_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('attachments')
      .select('id, name, path, mime_type, size_bytes, created_at')
      .eq('project_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('time_entries')
      .select(
        'id, start_time, paused_at, paused_seconds, task:tasks(id, project_id, title, project:projects(name, client:clients(name)))'
      )
      .is('end_time', null)
      .maybeSingle(),
    supabase
      .from('project_revisions')
      .select('id, note, status, created_at, closed_at')
      .eq('project_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('invoices')
      .select('id, number, status')
      .eq('project_id', id)
      .eq('kind', 'downpayment')
      .neq('status', 'void')
      .maybeSingle(),
    supabase
      .from('project_links')
      .select('id, label, url, created_at')
      .eq('project_id', id)
      .order('created_at', { ascending: true }),
  ])

  const phases = (phasesRes.data ?? []) as PhaseRow[]
  const tasks = (tasksRes.data ?? []) as TaskRow[]
  const subtasks = (subtasksRes.data ?? []) as SubtaskRow[]
  const invoices = invoicesRes.data ?? []
  const attachments = (attachmentsRes.data ?? []) as Attachment[]
  const revisions = (revisionsRes.data ?? []) as RevisionRow[]
  const downPayment = downPaymentRes.data as { id: string; number: string; status: string } | null
  const projectLinks = (linksRes.data ?? []) as ProjectLink[]
  const revisionIds = revisions.map((r) => r.id)
  const commentsRes = revisionIds.length
    ? await supabase
      .from('project_revision_comments')
      .select('id, revision_id, author_type, author_name, body, created_at')
      .in('revision_id', revisionIds)
      .order('created_at', { ascending: true })
    : { data: [] as RevisionCommentRow[] }
  const comments = (commentsRes.data ?? []) as RevisionCommentRow[]
  const taskIds = tasks.map((t) => t.id)
  const subtasksByTask = new Map<string, SubtaskRow[]>()
  for (const subtask of subtasks) {
    const list = subtasksByTask.get(subtask.parent_task_id) ?? []
    list.push(subtask)
    subtasksByTask.set(subtask.parent_task_id, list)
  }
  const tasksByPhase = new Map<string, TaskRow[]>()
  for (const task of tasks) {
    if (!task.phase_id) continue
    const list = tasksByPhase.get(task.phase_id) ?? []
    list.push(task)
    tasksByPhase.set(task.phase_id, list)
  }

  const phaseTitles = new Map(phases.map((phase) => [phase.id, phase.title]))
  const timerOptions: ProjectOption[] = [
    {
      id: project.id,
      name: project.name,
      clientName: project.client?.name ?? null,
      tasks: tasks
        .filter((t) => t.status !== 'done')
        .map((t) => ({
          id: t.id,
          title: t.title,
          phaseName: t.phase_id ? (phaseTitles.get(t.phase_id) ?? null) : null,
        })),
    },
  ]

  const activeRow = activeRes.data as unknown as
    | {
      id: string
      start_time: string
      paused_at: string | null
      paused_seconds: number | null
      task: {
        title: string
        project: { name: string; client: { name: string } | null } | null
      } | null
    }
    | null

  const active: ActiveTimer | null = activeRow
    ? {
      id: activeRow.id,
      startTime: activeRow.start_time,
      pausedAt: activeRow.paused_at,
      pausedSeconds: activeRow.paused_seconds ?? 0,
      label: activeRow.task
        ? `${activeRow.task.project?.client?.name ? `${activeRow.task.project.client.name} · ` : ''}${activeRow.task.project?.name ? `${activeRow.task.project.name} · ` : ''
        }${activeRow.task.title}`
        : 'Timer running',
    }
    : null

  const entries: TimeRow[] = taskIds.length
    ? (((await supabase
      .from('time_entries')
      .select('id, task_id, start_time, end_time, paused_at, duration_minutes, billable, invoice_id')
      .in('task_id', taskIds)
      .order('start_time', { ascending: false })).data ?? []) as TimeRow[])
    : []

  const totalMinutes = entries.reduce((sum, e) => sum + (e.duration_minutes ?? 0), 0)
  const unbilled = entries.filter((e) => e.invoice_id === null && e.billable && e.end_time)
  const unbilledMinutes = unbilled.reduce((sum, e) => sum + (e.duration_minutes ?? 0), 0)
  const projectInclusions = rateInclusions(project.inclusions)
  const hourlyRate = project.hourly_rate != null ? Number(project.hourly_rate) : null
  const fixedRate = project.fixed_rate != null ? Number(project.fixed_rate) : null
  // Down payments are a percentage of a total price — fixed_rate first, then a
  // linked flat-rate rate card entry (hourly rates have no total to split).
  const rateCardBase =
    project.service_rate && project.service_rate.unit !== 'hour' ? Number(project.service_rate.unit_rate) : null
  const downPaymentBase = fixedRate != null && fixedRate > 0 ? fixedRate : rateCardBase
  // A fixed fee is billed once; it is only outstanding while no live invoice
  // covers the project. Tracked time is never part of the value.
  const hasLiveInvoice = invoices.some((invoice) => invoice.status !== 'void')
  const unbilledValue =
    fixedRate != null
      ? hasLiveInvoice
        ? 0
        : fixedRate
      : hourlyRate != null
        ? decimalHours(unbilledMinutes) * hourlyRate
        : null
  const tasksDone = tasks.filter((t) => t.status === 'done').length
  const clientCurrency = project.client?.currency ?? 'PHP'

  // Home-currency equivalent of the unbilled value, so foreign-client work
  // still shows what it's worth to the freelancer. Only rendered when the
  // currencies differ and a rate exists.
  const home = await homeCurrency(supabase, claimsData.claims.sub as string)
  const docCurrency = normalizeCurrency(clientCurrency)
  const unbilledHome =
    unbilledValue != null && home !== docCurrency
      ? await convertAmount(supabase, unbilledValue, docCurrency, home)
      : null

  const unbilledHint = [
    hourlyRate != null ? `At ${money(hourlyRate, clientCurrency)}/hr` : null,
    fixedRate != null ? `Fixed ${money(fixedRate, clientCurrency)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const taskTitle = new Map(tasks.map((t) => [t.id, t.title]))

  return (
    <>
      {isDeleted && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/25 bg-danger-wash px-5 py-4">
          <p className="text-sm text-ink-2">This project is in Recently Deleted and will be removed for good after 30 days.</p>
          <ConfirmAction
            action={restoreDeletedProject}
            id={id}
            tone="confirm"
            title="Restore project?"
            confirmLabel="Restore"
            message={`Restore ${project.name}? It'll be back in your projects.`}
            className={`${btnSecondary} px-3! py-1.5! text-xs text-sprout-deep`}
          >
            Restore project
          </ConfirmAction>
        </div>
      )}
      <PageHeader
        back={<BackLink href={isDeleted ? '/projects?deleted=1' : '/projects'} label="Projects" />}
        title={project.name}
        description={
          project.client ? (
            <Link href={`/clients/${project.client.id}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              {project.client.name}
            </Link>
          ) : undefined
        }
        more={
          <>
            <Link href={`/projects/${id}/edit`} className={menuItem}>
              Edit
            </Link>
            <Link href={`/time?project=${id}`} className={menuItem}>
              Track Time
            </Link>
            <ConfirmAction
              action={duplicateProject}
              id={id}
              tone="confirm"
              title="Duplicate project?"
              confirmLabel="Duplicate"
              message={`Create "${project.name} (copy)" with the same client, rates, phases, tasks, and subtasks? Progress resets — every task starts as to-do with no due date.`}
              className={menuItem}
            >
              Duplicate
            </ConfirmAction>
            <ConfirmAction
              action={saveProjectAsTemplate}
              id={id}
              tone="confirm"
              title="Save as template?"
              confirmLabel="Save template"
              message={`Save "${project.name}" as a reusable template? It keeps the name, description, and rates — you can start new projects from it on the Projects page.`}
              className={menuItem}
            >
              Save as Template
            </ConfirmAction>
          </>
        }
      >
        <Link href={`/projects/${id}/edit`} className={`${btnSecondary} ${focus}`}>
          Edit
        </Link>
        <Link href={`/time?project=${id}`} className={`${btnSecondary} ${focus}`}>
          Track Time
        </Link>
        <ConfirmAction
          action={duplicateProject}
          id={id}
          tone="confirm"
          title="Duplicate project?"
          confirmLabel="Duplicate"
          message={`Create "${project.name} (copy)" with the same client, rates, phases, tasks, and subtasks? Progress resets — every task starts as to-do with no due date.`}
          className={`${btnSecondary} ${focus}`}
        >
          Duplicate
        </ConfirmAction>
        <ConfirmAction
          action={saveProjectAsTemplate}
          id={id}
          tone="confirm"
          title="Save as template?"
          confirmLabel="Save template"
          message={`Save "${project.name}" as a reusable template? It keeps the name, description, and rates — you can start new projects from it on the Projects page.`}
          className={`${btnSecondary} ${focus}`}
        >
          Save as Template
        </ConfirmAction>
        {project.client && (
          <Link
            href={`/quotations/new?client_id=${project.client.id}&project_id=${id}`}
            className={`${btnSecondary} ${focus}`}
          >
            New Quotation
          </Link>
        )}
        <Link href={`/invoices/new?project_id=${id}`} className={`${btnPrimary} ${focus}`}>
          New Invoice
        </Link>
      </PageHeader>

      {project.description && <p className="mb-6 max-w-3xl whitespace-pre-line text-ink-2">{project.description}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Tracked" value={hoursFromMinutes(totalMinutes)} />
        <Stat label="Unbilled" value={hoursFromMinutes(unbilledMinutes)} hint="Billable hours not yet invoiced" />
        <Stat
          label="Unbilled Value"
          value={unbilledValue != null ? money(unbilledValue, clientCurrency) : '—'}
          hint={
            [
              unbilledHint ||
                (hourlyRate == null && fixedRate == null ? 'No rate set on this project.' : null),
              unbilledHome != null ? `≈ ${money(unbilledHome, home)}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
        />
        <Stat label="Tasks Done" value={`${tasksDone}/${tasks.length}`} />
      </div>

      <div className="mt-8 space-y-4">
        {active && <RunningTimerCard active={active} />}
        <section className={`${card} p-5`}>
          <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Start a Timer</h2>
          <div className="mt-4">
            <StartTimer
              projects={timerOptions}
              initialProjectId={id}
              hasRunning={Boolean(active)}
              emptyMessage="Add an open task, then you can start tracking time here."
            />
          </div>
        </section>

        {projectInclusions.length > 0 && (
          <section className={`${card} p-5`}>
            <h2 className={`${display.className} text-lg font-bold tracking-tight`}>What&rsquo;s included</h2>
            <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
              {projectInclusions.map((item, index) => (
                <li key={index} className="flex gap-2.5">
                  <span className="text-ink-3" aria-hidden>
                    •
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <RevisionPanel
          projectId={id}
          included={project.revisions_included}
          revisions={revisions}
          comments={comments}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section>
          <Collapsible title="Phases & Tasks" count={tasks.length}>
            <div className="space-y-4">
              <AddPhaseForm projectId={id} />

              {phases.map((phase, phaseIndex) => {
                const phaseTasks = tasksByPhase.get(phase.id) ?? []
                return (
                  <PhaseCard
                    key={phase.id}
                    count={phaseTasks.length}
                    title={
                      <InlineRename
                        action={updatePhase}
                        id={phase.id}
                        value={phase.title}
                        label={`phase ${phase.title}`}
                        className="text-sm font-semibold"
                      />
                    }
                    actions={
                      <>
                        <MoveItem
                          action={movePhase}
                          id={phase.id}
                          direction="up"
                          disabled={phaseIndex === 0}
                          label={phase.title}
                        />
                        <MoveItem
                          action={movePhase}
                          id={phase.id}
                          direction="down"
                          disabled={phaseIndex === phases.length - 1}
                          label={phase.title}
                        />
                        <ConfirmAction
                          action={deletePhase}
                          id={phase.id}
                          message="Delete this phase? Its tasks will be kept and moved to Unassigned."
                          extra={{ project_id: id }}
                          className={`${btnDanger} px-2.5 py-1.5 text-xs`}
                        >
                          Delete Phase
                        </ConfirmAction>
                      </>
                    }
                  >
                    {phaseTasks.length > 0 && (
                      <ul className="mt-3 divide-y divide-line">
                        {phaseTasks.map((t, taskIndex) => (
                          <TaskItem
                            key={t.id}
                            task={t}
                            subtasks={subtasksByTask.get(t.id) ?? []}
                            projectId={id}
                            isFirst={taskIndex === 0}
                            isLast={taskIndex === phaseTasks.length - 1}
                          />
                        ))}
                      </ul>
                    )}
                    <div className="mt-3">
                      <AddTaskForm projectId={id} phaseId={phase.id} />
                    </div>
                  </PhaseCard>
                )
              })}
            </div>
          </Collapsible>
        </section>

        <section>
          <Collapsible title="Invoices" count={invoices.length}>
            {invoices.length === 0 ? (
              <div className={`${card} p-6 text-sm text-ink-2`}>No invoices for this project yet.</div>
            ) : (
              <div className={`${card} divide-y divide-line`}>
                {invoices.map((inv) => (
                  <Link
                    key={inv.id}
                    href={`/invoices/${inv.id}`}
                    className={`flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-canvas/60 ${focus}`}
                  >
                    <span className="font-semibold text-sprout-deep">{inv.number}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-ink-3">{formatDate(inv.issue_date)}</span>
                      <StatusBadge status={inv.status} />
                      <span className="tabular-nums text-sm">{money(inv.total, inv.currency)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </Collapsible>
        </section>
      </div>

      <div className="mt-8">
        <AttachmentSection
          title="Files"
          description="Attach briefs, reference images, and finished deliverables to this project."
          parentType="project"
          parentId={id}
          attachments={attachments}
          emptyText="No files attached yet."
        />
      </div>

      <ProjectLinks projectId={id} links={projectLinks} />

      <section className="mt-8">
        <h2 className={`${display.className} mb-3 text-xl font-extrabold tracking-tight`}>Recent Time</h2>
        {entries.length === 0 ? (
          <div className={`${card} p-6 text-sm text-ink-2`}>No time tracked for this project yet.</div>
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Task</th>
                    <th className={th}>Duration</th>
                    <th className={th}>Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {entries.slice(0, 12).map((e) => (
                    <tr key={e.id} className={rowHover}>
                      <td className="px-5 py-3 text-ink-2">{formatDate(e.start_time)}</td>
                      <td className="px-5 py-3">{taskTitle.get(e.task_id) ?? '—'}</td>
                      <td className="px-5 py-3 tabular-nums">
                        {e.end_time ? (
                          hoursFromMinutes(e.duration_minutes)
                        ) : e.paused_at ? (
                          <span className="text-mango-deep">Paused</span>
                        ) : (
                          <span className="text-sprout-deep">Running…</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-ink-2">
                        {e.invoice_id ? (
                          <span className="text-sprout-deep">Invoiced</span>
                        ) : e.billable ? (
                          'Unbilled'
                        ) : (
                          'Not billable'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {!isDeleted && (
        <section className={`${card} mt-8 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div>
            <h2 className="text-sm font-semibold text-ink-2">Danger Zone</h2>
            <p className="mt-1 text-sm text-ink-2">Deleted projects go to Recently Deleted for 30 days before they&apos;re removed for good.</p>
          </div>
          <ConfirmAction
            action={deleteProject}
            id={id}
            message="Move this project to Recently Deleted? You can restore it for 30 days."
            className={btnDanger}
          >
            Delete Project
          </ConfirmAction>
        </section>
      )}
    </>
  )
}
