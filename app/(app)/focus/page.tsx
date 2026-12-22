import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { formatDate, money, nowDateInput } from '@/lib/format'
import { PageHeader } from '@/components/ui/page-header'
import { CountUpValue } from '@/components/ui/count-up'
import { btnSecondary, card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'
import { Calendar, type CalendarCell } from './calendar'
import { BatchTodoDialog, type DeliverableOption } from './batch-todo-dialog'
import { FocusTabs } from './focus-tabs'
import { TodoForm } from './todo-form'
import { type TodoItemData } from './todo-item'
import { TodoView } from './todo-view'
import { DeliverablesView, type DeliverableBoardItem } from './deliverables-view'
import { ClickGuard, DueDatePicker, DueTimePicker } from '../projects/due-date-picker'
import { setPhaseDueDate, setTaskDueDate, setTaskDueTime } from '../projects/actions'
import { TaskStatusSelect } from '../projects/task-controls'
import { AddToTodayButton } from './add-to-today'
import { CallForm } from './call-form'
import { CallItem } from './call-item'
import { callManilaDate, callManilaTime, mapCallRow, type CallRow } from '@/lib/call'
import { deadlineCountdown, deadlineState, dueAt, formatDueTime } from '@/lib/due'
import { createTodo, deleteNote, deleteTodo, remindDueSoon, toggleTodo, updateNote } from './actions'
import { DueSoonReminders } from './task-reminders'
import { NoteCard, type NoteData } from './note-card'
import { sanitizeNoteHtml } from '@/lib/note-html'

export const metadata: Metadata = {
  title: 'Focus · WorkSprout',
}

const MONTH_RE = /^(\d{4})-(\d{2})$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

type DeliverableTask = {
  id: string
  title: string
  status: string | null
  project_id: string
  phase_id: string | null
  due_date: string | null
  due_time: string | null
}
type DeliverableSubtask = { id: string; title: string; status: string | null; project_id: string; parent_task_id: string }

function statusDot(status: string | null): string {
  if (status === 'done') return 'bg-sprout'
  if (status === 'in_progress') return 'bg-mango'
  return 'bg-ink-4/50'
}

function DeliverableTaskItem({
  task,
  subtasks,
  todayIso,
  now,
}: {
  task: DeliverableTask
  subtasks: DeliverableSubtask[]
  todayIso: string
  now: Date
}) {
  const dueState = deadlineState({
    dueDate: task.due_date,
    dueTime: task.due_time,
    done: task.status === 'done',
    now,
    today: todayIso,
  })
  const overdue = dueState === 'overdue' || dueState === 'overdue-recent'
  const countdown =
    dueState === 'soon' || dueState === 'overdue-recent'
      ? deadlineCountdown(dueAt(task.due_date, task.due_time)!, now)
      : null
  const timeLabel = formatDueTime(task.due_time)

  return (
    <li className="px-5 py-3.5 transition-colors hover:bg-canvas/50">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <TaskStatusSelect id={task.id} status={task.status ?? 'todo'} />
          <span
            className={`min-w-0 truncate text-sm font-medium ${
              task.status === 'done' ? 'text-ink-3 line-through' : 'text-ink'
            }`}
          >
            {task.title}
          </span>
          {task.due_date && (
            <span
              className={`shrink-0 text-xs ${
                overdue ? 'font-medium text-danger' : 'text-ink-3'
              }`}
            >
              {overdue ? `Overdue · ${formatDate(task.due_date)}` : formatDate(task.due_date)}
              {timeLabel ? ` · ${timeLabel}` : ''}
            </span>
          )}
          {countdown && (
            <span
              className={`shrink-0 rounded-chip px-2 py-0.5 text-[11px] font-semibold ${
                dueState === 'soon' ? 'bg-mango-wash text-mango-deep' : 'bg-danger-wash text-danger'
              }`}
            >
              {countdown}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <DueTimePicker
            id={task.id}
            dueTime={task.due_time}
            onPick={setTaskDueTime}
            label={`Due time for ${task.title}`}
            urgency={overdue ? 'overdue' : dueState === 'soon' ? 'soon' : 'open'}
          />
          <DueDatePicker
            id={task.id}
            dueDate={task.due_date}
            onPick={setTaskDueDate}
            label={`Target date for ${task.title}`}
            overdue={overdue}
          />
          {task.status !== 'done' && (
            <AddToTodayButton title={task.title} projectId={task.project_id} dueDate={todayIso} />
          )}
        </span>
      </div>

      {subtasks.length > 0 && (
        <ul className="mt-2.5 space-y-2 border-l-2 border-sprout/30 pl-4">
          {subtasks.map((subtask) => (
            <li key={subtask.id} className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(subtask.status)}`} aria-hidden="true" />
                <span
                  className={`min-w-0 truncate text-sm ${
                    subtask.status === 'done' ? 'text-ink-3 line-through' : 'text-ink-2'
                  }`}
                >
                  {subtask.title}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {subtask.status !== 'done' && (
                  <AddToTodayButton title={subtask.title} projectId={subtask.project_id} dueDate={todayIso} />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function isoDate(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return isoDate(dt)
}

function monthParts(ym: string): [number, number] {
  const match = MONTH_RE.exec(ym)!
  return [Number(match[1]), Number(match[2])]
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function monthLabel(y: number, m: number): string {
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = monthParts(ym)
  return isoDate(new Date(Date.UTC(y, m - 1 + delta, 1))).slice(0, 7)
}

function relativeDay(dayIso: string, todayIso: string): string {
  if (dayIso === todayIso) return 'Today'
  if (dayIso === addDaysIso(todayIso, 1)) return 'Tomorrow'
  if (dayIso === addDaysIso(todayIso, -1)) return 'Yesterday'
  return ''
}

function summarize(
  rows: { due_date: string | null; done: boolean }[],
): Map<string, { total: number; done: number }> {
  const stats = new Map<string, { total: number; done: number }>()
  for (const row of rows) {
    if (!row.due_date) continue
    const s = stats.get(row.due_date) ?? { total: 0, done: 0 }
    s.total += 1
    if (row.done) s.done += 1
    stats.set(row.due_date, s)
  }
  return stats
}

function FocusStat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent: string }) {
  return (
    <div className={`${card} relative overflow-hidden p-5`}>
      <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} aria-hidden="true" />
      <p className="text-meta font-medium text-ink-3">{label}</p>
      <p className={`${display.className} mt-2 text-[1.75rem] font-extrabold leading-none tabular-nums`}>
        <CountUpValue value={value} />
      </p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

export default async function FocusPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; day?: string }>
}) {
  const params = await searchParams
  const todayIso = nowDateInput()
  const now = new Date()

  let monthIso = todayIso.slice(0, 7)
  if (params.month && MONTH_RE.test(params.month)) {
    const [, m] = monthParts(params.month)
    if (m >= 1 && m <= 12) monthIso = params.month
  }

  let dayIso = todayIso
  if (params.day && DAY_RE.test(params.day)) {
    dayIso = params.day
  } else if (todayIso.slice(0, 7) !== monthIso) {
    dayIso = `${monthIso}-01`
  }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')
  const userId = claimsData.claims.sub

  const [y, m] = monthParts(monthIso)
  const monthStartIso = `${monthIso}-01`
  const monthEndIso = `${monthIso}-${pad(daysInMonth(y, m))}`
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const totalDays = lead + daysInMonth(y, m)
  const trail = (7 - (totalDays % 7)) % 7
  const gridStartIso = addDaysIso(monthStartIso, -lead)
  const gridEndIso = addDaysIso(monthEndIso, trail)
  const historyStartIso = addDaysIso(todayIso, -366)

  const [monthRes, dayRes, historyRes, projectsRes, phasesRes, tasksRes, subtasksRes, clientsRes, callsRes, notesRes, invoicesRes] =
    await Promise.all([
      supabase
        .from('todos')
        .select('id, title, due_date, completed_at')
        .eq('user_id', userId)
        .gte('due_date', gridStartIso)
        .lte('due_date', gridEndIso)
        .order('created_at', { ascending: true }),
      supabase
        .from('todos')
        .select('id, title, completed_at, project:projects(id, name)')
        .eq('user_id', userId)
        .eq('due_date', dayIso)
        .order('created_at', { ascending: true }),
      supabase
        .from('todos')
        .select('due_date, completed_at')
        .eq('user_id', userId)
        .gte('due_date', historyStartIso)
        .lte('due_date', todayIso),
      supabase.from('projects').select('id, name').is('deleted_at', null).order('name', { ascending: true }),
      supabase
        .from('phases')
        .select('id, title, position, project_id, due_date')
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('tasks')
        .select('id, title, status, project_id, phase_id, due_date, due_time')
        // Matches the project page: position is scoped per (project, phase), so
        // cross-group ties fall back to created_at and each group stays ordered.
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('subtasks')
        .select('id, title, status, project_id, parent_task_id')
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      // Archived clients can't receive new appointments.
      supabase.from('clients').select('id, name').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      supabase
        .from('calls')
        .select(
          'id, title, scheduled_at, duration_minutes, location, notes, status, client_id, invited_at, invited_to, public_token, client:clients(name, email)',
        )
        .order('scheduled_at', { ascending: true }),
      supabase
        .from('notes')
        .select(
          'id, title, body, body_html, day, project_id, client_id, updated_at, project:projects(name), client:clients(name)',
        )
        .order('updated_at', { ascending: false })
        .limit(200),
      // Open invoices only — the Billing card surfaces what needs a nudge.
      supabase
        .from('invoice_balances')
        .select('id, number, status, client_name, due_date, balance, currency')
        .not('status', 'in', '("paid","void")')
        .gt('balance', 0)
        .order('due_date', { ascending: true, nullsFirst: false })
        .limit(50),
    ])

  const clients = (clientsRes.data ?? []) as { id: string; name: string }[]
  const calls = ((callsRes.data ?? []) as unknown as CallRow[]).map(mapCallRow)
  const callsByDate = new Map<string, { id: string; title: string; timeLabel: string }[]>()
  for (const call of calls) {
    if (call.status !== 'cancelled') {
      const date = callManilaDate(call.scheduledAt)
      if (date) {
        const list = callsByDate.get(date) ?? []
        list.push({
          id: call.id,
          title: call.title,
          timeLabel: callManilaTime(call.scheduledAt),
        })
        callsByDate.set(date, list)
      }
    }
  }

  const todosByDate = new Map<string, { id: string; title: string; done: boolean; overdue: boolean }[]>()
  for (const row of (monthRes.data ?? []) as {
    id: string
    title: string
    due_date: string
    completed_at: string | null
  }[]) {
    const list = todosByDate.get(row.due_date) ?? []
    const done = Boolean(row.completed_at)
    list.push({
      id: row.id,
      title: row.title,
      done,
      overdue: !done && row.due_date < todayIso,
    })
    todosByDate.set(row.due_date, list)
  }

  // --- Calendar grid (Sunday-first) spanning full weeks of the month.
  const cells: CalendarCell[] = []
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  for (let cursor = gridStartIso; cursor <= gridEndIso; cursor = addDaysIso(cursor, 1)) {
    const [, cm, cd] = cursor.split('-').map(Number)
    cells.push({
      day: cd,
      monthShort: shortMonths[cm - 1] ?? '',
      iso: cursor,
      href: `/focus?month=${cursor.slice(0, 7)}&day=${cursor}`,
      isCurrentMonth: cursor.slice(0, 7) === monthIso,
      isToday: cursor === todayIso,
      isSelected: cursor === dayIso,
      todos: todosByDate.get(cursor) ?? [],
      calls: callsByDate.get(cursor) ?? [],
      deliverables: [],
    })
  }

  const tasks = (tasksRes.data ?? []) as DeliverableTask[]

  // --- Streaks from up to a year of history.
  const historyTodos = (historyRes.data ?? []) as { due_date: string; completed_at: string | null }[]
  const historyStats = summarize([
    ...historyTodos.map((row) => ({ due_date: row.due_date, done: Boolean(row.completed_at) })),
    ...tasks
      .filter((task) => task.due_date && task.due_date >= historyStartIso && task.due_date <= todayIso)
      .map((task) => ({ due_date: task.due_date, done: task.status === 'done' })),
  ])
  const wonDates = new Set<string>()
  for (const [date, s] of historyStats) {
    if (s.total > 0 && s.total === s.done) wonDates.add(date)
  }

  const streakAnchor = wonDates.has(todayIso) ? todayIso : addDaysIso(todayIso, -1)
  let currentStreak = 0
  for (let cursor = streakAnchor; wonDates.has(cursor); cursor = addDaysIso(cursor, -1)) currentStreak += 1

  let bestStreak = 0
  let run = 0
  let previous: string | null = null
  for (const date of [...wonDates].sort()) {
    run = previous && addDaysIso(previous, 1) === date ? run + 1 : 1
    if (run > bestStreak) bestStreak = run
    previous = date
  }

  let wonThisMonth = 0
  for (const date of wonDates) {
    if (date >= monthStartIso && date <= monthEndIso) wonThisMonth += 1
  }

  // --- Selected day's list.
  const dayRows = (dayRes.data ?? []) as unknown as TodoItemData[]
  const dayTotal = dayRows.length
  const dayDone = dayRows.filter((row) => row.completed_at).length
  const dayWon = dayTotal > 0 && dayDone === dayTotal
  const donePercent = dayTotal > 0 ? Math.round((dayDone / dayTotal) * 100) : 0

  const projects = projectsRes.data ?? []
  const phases = phasesRes.data ?? []
  const subtasks = (subtasksRes.data ?? []) as DeliverableSubtask[]
  const subtasksByTask = new Map<string, DeliverableSubtask[]>()
  for (const subtask of subtasks) {
    const list = subtasksByTask.get(subtask.parent_task_id) ?? []
    list.push(subtask)
    subtasksByTask.set(subtask.parent_task_id, list)
  }
  const phasesByProject = new Map<string, typeof phases>()
  for (const phase of phases) {
    const list = phasesByProject.get(phase.project_id) ?? []
    list.push(phase)
    phasesByProject.set(phase.project_id, list)
  }
  const tasksByProject = new Map<string, DeliverableTask[]>()
  for (const task of tasks) {
    const list = tasksByProject.get(task.project_id) ?? []
    list.push(task)
    tasksByProject.set(task.project_id, list)
  }
  const deliverableCount = tasks.length + subtasks.length

  // Populate per-day deliverables on the calendar grid.
  const deliverablesByDate = new Map<string, { id: string; title: string; done: boolean; overdue: boolean }[]>()
  for (const task of tasks) {
    if (!task.due_date) continue
    const list = deliverablesByDate.get(task.due_date) ?? []
    const done = task.status === 'done'
    list.push({
      id: task.id,
      title: task.title,
      done,
      overdue: !done && task.due_date < todayIso,
    })
    deliverablesByDate.set(task.due_date, list)
  }
  for (const cell of cells) {
    cell.deliverables = deliverablesByDate.get(cell.iso) ?? []
  }

  const projectNames = new Map(projects.map((project) => [project.id, project.name]))
  const notes: NoteData[] = ((notesRes.data ?? []) as unknown as {
    id: string
    title: string | null
    body: string
    body_html: string | null
    day: string | null
    project_id: string | null
    client_id: string | null
    project: { name: string } | null
    client: { name: string } | null
    updated_at: string
  }[]).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    body_html: row.body_html ? sanitizeNoteHtml(row.body_html) : null,
    day: row.day,
    project_id: row.project_id,
    client_id: row.client_id,
    projectName: row.project?.name ?? null,
    clientName: row.client?.name ?? null,
    updated_at: row.updated_at,
  }))
  const dayNotes = notes.filter((note) => note.day === dayIso)

  // Billing card: overdue sent invoices first, then drafts still waiting to
  // go out — the money items a daily plan shouldn't make you hunt for.
  type BillingRow = {
    id: string
    number: string
    status: string
    client_name: string | null
    due_date: string | null
    balance: number | string
    currency: string | null
  }
  const billingRows = ((invoicesRes.data ?? []) as BillingRow[])
    .map((row) => ({
      ...row,
      overdue:
        row.status !== 'draft' &&
        row.due_date != null &&
        row.due_date < todayIso,
    }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
    .slice(0, 6)
  const phaseTitles = new Map(phases.map((phase) => [phase.id, phase.title]))
  const deliverableBoardItems: DeliverableBoardItem[] = tasks.map((task) => {
    const dueState = deadlineState({
      dueDate: task.due_date,
      dueTime: task.due_time,
      done: task.status === 'done',
      now,
      today: todayIso,
    })
    const timeLabel = formatDueTime(task.due_time)
    const dueText = task.due_date ? relativeDay(task.due_date, todayIso) || formatDate(task.due_date) : null
    return {
      id: task.id,
      title: task.title,
      status: task.status ?? 'todo',
      projectId: task.project_id,
      projectName: projectNames.get(task.project_id) ?? 'Project',
      phaseTitle: task.phase_id ? (phaseTitles.get(task.phase_id) ?? null) : null,
      dueLabel: dueText ? `${dueText}${timeLabel ? ` ${timeLabel}` : ''}` : null,
      overdue: dueState === 'overdue' || dueState === 'overdue-recent',
    }
  })
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  // To-do titles get a "Phase · Task" prefix so same-named tasks stay
  // distinguishable; unphased work falls back to the project name.
  const contextLabel = (projectId: string, phaseId: string | null) =>
    (phaseId ? phaseTitles.get(phaseId) : null) ?? projectNames.get(projectId) ?? 'Project'
  const unfinishedDeliverables: DeliverableOption[] = [
    ...tasks
      .filter((t) => t.status !== 'done')
      .map((t) => ({
        id: `task:${t.id}`,
        title: t.title,
        projectId: t.project_id,
        projectName: projectNames.get(t.project_id) ?? 'Project',
        contextLabel: contextLabel(t.project_id, t.phase_id),
        dueDate: t.due_date,
        kind: 'task' as const,
      })),
    ...subtasks
      .filter((s) => s.status !== 'done')
      .map((s) => ({
        id: `subtask:${s.id}`,
        title: s.title,
        projectId: s.project_id,
        projectName: projectNames.get(s.project_id) ?? 'Project',
        contextLabel: contextLabel(s.project_id, taskById.get(s.parent_task_id)?.phase_id ?? null),
        dueDate: null,
        kind: 'subtask' as const,
      })),
  ]
  // The selected day's deliverables: everything due that day, plus overdue
  // unfinished tasks surfaced on today so they can't silently age out.
  const dayDeliverables = tasks
    .filter(
      (task) =>
        task.due_date === dayIso ||
        (dayIso === todayIso && task.due_date != null && task.due_date < todayIso && task.status !== 'done'),
    )
    .sort(
      (a, b) =>
        (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
        (a.due_time ?? '').localeCompare(b.due_time ?? '') ||
        a.title.localeCompare(b.title),
    )

  // Deliverables tab: unfinished tasks due within the next 3 days (today +2),
  // earliest first — the "what's coming" glanceable list.
  const upcomingEndIso = addDaysIso(todayIso, 2)
  const upcomingDeliverables = tasks
    .filter(
      (task) =>
        task.due_date != null &&
        task.due_date >= todayIso &&
        task.due_date <= upcomingEndIso &&
        task.status !== 'done',
    )
    .sort(
      (a, b) =>
        (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
        (a.due_time ?? '').localeCompare(b.due_time ?? '') ||
        a.title.localeCompare(b.title),
    )

  const dayParam = params.day && DAY_RE.test(params.day) ? `&day=${params.day}` : ''
  const prevHref = `/focus?month=${shiftMonth(monthIso, -1)}${dayParam}`
  const nextHref = `/focus?month=${shiftMonth(monthIso, 1)}${dayParam}`
  const relative = relativeDay(dayIso, todayIso)

  const dayCalls = calls.filter((call) => callManilaDate(call.scheduledAt) === dayIso)
  const upcomingCalls = calls
    .filter(
      (call) =>
        call.status === 'scheduled' &&
        callManilaDate(call.scheduledAt) >= todayIso &&
        callManilaDate(call.scheduledAt) !== dayIso,
    )
    .slice(0, 8)

  const callSidebar = (
    <section className={`${card} self-start overflow-hidden`}>
      <div className="h-1 bg-mango" aria-hidden="true" />
      <div className="p-5">
        <div className="border-b border-line pb-3">
          <h2 className={`${display.className} text-base font-bold tracking-tight`}>Schedule a call</h2>
          <p className="mt-0.5 text-xs text-ink-3">Selected day: {formatDate(dayIso)}</p>
        </div>
        <div className="mt-4">
          <CallForm clients={clients} defaultDate={dayIso} />
        </div>
      </div>
    </section>
  )

  const callList = (
    <div className="space-y-6">
      <section>
        <div className="flex items-center justify-between gap-2">
          <h2 className={`${display.className} text-base font-bold tracking-tight`}>
            Calls on {formatDate(dayIso)}
          </h2>
          <span className="rounded-full bg-mango-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-mango-deep">
            {dayCalls.length}
          </span>
        </div>
        {dayCalls.length === 0 ? (
          <div className={`${card} mt-3 px-5 py-8 text-center text-sm text-ink-3`}>
            No calls scheduled for this day. Schedule one beside the calendar.
          </div>
        ) : (
          <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
            {dayCalls.map((call) => (
              <CallItem key={call.id} call={call} clients={clients} />
            ))}
          </ul>
        )}
      </section>

      {upcomingCalls.length > 0 && (
        <section>
          <div className="flex items-center justify-between gap-2">
            <h2 className={`${display.className} text-base font-bold tracking-tight`}>Upcoming</h2>
            <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-2">
              {upcomingCalls.length}
            </span>
          </div>
          <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
            {upcomingCalls.map((call) => (
              <CallItem key={call.id} call={call} clients={clients} showDate />
            ))}
          </ul>
        </section>
      )}
    </div>
  )

  return (
    <>
      <PageHeader title="Focus" description="Plan your day, check off your to-dos, and keep your streak alive.">
        <Link href="/focus/standup" className={`inline-flex items-center gap-2 ${btnSecondary} ${focus}`}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ink-3"
          >
            <path d="M8 2v4m8-4v4M3 10h18" />
            <rect width="18" height="18" x="3" y="4" rx="2" />
            <path d="M9 15l2 2 4-4" />
          </svg>
          Stand-up
        </Link>
        <Link href="/focus/notes" className={`inline-flex items-center gap-2 ${btnSecondary} ${focus}`}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ink-3"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8" />
            <path d="M8 17h5" />
          </svg>
          <span>Notes</span>
          {notes.length > 0 && (
            <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-bold tabular-nums text-ink-2">
              {notes.length}
            </span>
          )}
        </Link>
      </PageHeader>
      <DueSoonReminders action={remindDueSoon} />
      <FocusTabs
        dayTotal={dayTotal}
        deliverableCount={deliverableCount}
        callCount={dayCalls.length}
        stats={
          <div className="grid gap-4 sm:grid-cols-3">
            <FocusStat
              label="Current Streak"
              value={currentStreak > 0 ? `${currentStreak} Day${currentStreak === 1 ? '' : 's'}` : '—'}
              accent="bg-sprout"
            />
            <FocusStat
              label="Best Streak"
              value={bestStreak > 0 ? `${bestStreak} Day${bestStreak === 1 ? '' : 's'}` : '—'}
              accent="bg-mango"
            />
            <FocusStat label="Days Won" value={String(wonThisMonth)} hint="this month" accent="bg-ink/25" />
          </div>
        }
        calendar={
          <Calendar
            label={monthLabel(y, m)}
            prevHref={prevHref}
            nextHref={nextHref}
            todayHref={dayIso !== todayIso || monthIso !== todayIso.slice(0, 7) ? '/focus' : undefined}
            selectedDayIso={dayIso}
            actions={<BatchTodoDialog deliverables={unfinishedDeliverables} defaultDate={dayIso} />}
            cells={cells}
          />
        }
        todoSidebar={
          <section className={`${card} self-start overflow-hidden`}>
            <div className="h-1 bg-sprout" aria-hidden="true" />
            <div className="p-5">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
                <div>
                  <h2 className={`${display.className} text-base font-bold tracking-tight`}>{formatDate(dayIso)}</h2>
                  {relative && (
                    <span className="mt-1 inline-block rounded-full bg-sprout-wash px-2 py-0.5 text-[11px] font-semibold text-sprout-deep">
                      {relative}
                    </span>
                  )}
                </div>
                {dayWon && (
                  <span className="rounded-full bg-sprout px-2.5 py-1 text-xs font-semibold text-white">
                    Day won
                  </span>
                )}
              </div>

              {dayTotal > 0 && (
                <div className="mt-3.5">
                  <div className="h-1.5 overflow-hidden rounded-full bg-ink/10">
                    <div className="h-full rounded-full bg-sprout transition-all" style={{ width: `${donePercent}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-ink-3">
                    {dayDone} of {dayTotal} done{dayWon ? ' — keep it up!' : ''}
                  </p>
                </div>
              )}

              <div className="mt-4">
                <TodoForm key={`${dayIso}:${dayTotal}`} action={createTodo} projects={projects} defaultDate={dayIso} />
              </div>
            </div>
          </section>
        }
        todoList={
          <>
          <TodoView
            dayLabel={formatDate(dayIso)}
            todos={dayRows}
            doneCount={dayDone}
            totalCount={dayTotal}
            toggleAction={toggleTodo}
            deleteAction={deleteTodo}
          />

          {dayDeliverables.length > 0 && (
            <section className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className={`${display.className} text-base font-bold tracking-tight`}>
                  Deliverables due
                </h2>
                <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-2">
                  {dayDeliverables.filter((task) => task.status !== 'done').length} open
                </span>
              </div>
              <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
                {dayDeliverables.map((task) => {
                  const dueState = deadlineState({
                    dueDate: task.due_date,
                    dueTime: task.due_time,
                    done: task.status === 'done',
                    now,
                    today: todayIso,
                  })
                  const overdue = dueState === 'overdue' || dueState === 'overdue-recent'
                  const countdown =
                    dueState === 'soon' || dueState === 'overdue-recent'
                      ? deadlineCountdown(dueAt(task.due_date, task.due_time)!, now)
                      : null
                  const timeLabel = formatDueTime(task.due_time)
                  return (
                    <li key={task.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <TaskStatusSelect id={task.id} status={task.status ?? 'todo'} />
                        <Link
                          href={`/projects/${task.project_id}`}
                          className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-control ${focus}`}
                        >
                          <span className="min-w-0">
                            <span
                              className={`block truncate text-sm font-medium ${
                                task.status === 'done' ? 'text-ink-3 line-through' : 'text-ink'
                              }`}
                            >
                              {task.title}
                            </span>
                            <span className="block truncate text-xs text-ink-3">
                              {projectNames.get(task.project_id) ?? 'Project'}
                              {task.due_date
                                ? ` · Due ${formatDate(task.due_date)}${timeLabel ? ` ${timeLabel}` : ''}`
                                : ''}
                            </span>
                          </span>
                        </Link>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {countdown ? (
                          <span
                            className={`rounded-chip px-2 py-0.5 text-[11px] font-semibold ${
                              dueState === 'soon'
                                ? 'bg-mango-wash text-mango-deep'
                                : 'bg-danger-wash text-danger'
                            }`}
                          >
                            {countdown}
                          </span>
                        ) : overdue ? (
                          <span className="text-xs font-medium text-danger">Overdue</span>
                        ) : null}
                        {task.status !== 'done' && (
                          <AddToTodayButton
                            title={task.title}
                            projectId={task.project_id}
                            dueDate={todayIso}
                          />
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="mt-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className={`${display.className} text-base font-bold tracking-tight`}>Notes</h2>
              {dayNotes.length > 0 && (
                <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-2">
                  {dayNotes.length}
                </span>
              )}
            </div>
            {dayNotes.length > 0 && (
              <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
                {dayNotes.map((note) => (
                  <NoteCard
                    key={note.id}
                    note={note}
                    updateAction={updateNote}
                    deleteAction={deleteNote}
                    projects={projects}
                    clients={clients}
                  />
                ))}
              </ul>
            )}
          </section>

          {billingRows.length > 0 && (
            <section className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className={`${display.className} text-base font-bold tracking-tight`}>Billing</h2>
                <Link href="/invoices" className={`text-xs font-semibold text-sprout-deep hover:underline ${focus}`}>
                  All invoices →
                </Link>
              </div>
              <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
                {billingRows.map((row) => (
                  <li key={row.id}>
                    <Link
                      href={`/invoices/${row.id}`}
                      className={`flex items-center justify-between gap-3 px-5 py-3 hover:bg-canvas/60 ${focus}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink">
                          {row.number}
                          {row.client_name ? <span className="font-normal text-ink-3"> · {row.client_name}</span> : null}
                        </span>
                        <span className="block text-xs text-ink-3">
                          {row.status === 'draft'
                            ? 'Draft — ready to send'
                            : row.due_date
                              ? `Due ${formatDate(row.due_date)}`
                              : 'Sent — awaiting payment'}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5">
                        {row.overdue && (
                          <span className="rounded-chip bg-danger-wash px-2 py-0.5 text-[11px] font-semibold text-danger">
                            Overdue
                          </span>
                        )}
                        <span className="text-sm font-semibold tabular-nums text-ink">
                          {money(row.balance, row.currency ?? 'PHP')}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          </>
        }
        deliverablesList={
          deliverableCount === 0 ? (
            <div className={`${card} px-5 py-12 text-center text-sm text-ink-3`}>
              No project deliverables yet. Add tasks inside a project and they will show up here.
            </div>
          ) : (
            <DeliverablesView
              totalCount={tasks.length}
              openCount={tasks.filter((t) => t.status !== 'done').length}
              todayIso={todayIso}
              boardItems={deliverableBoardItems}
              listView={
                <div className="space-y-6">
              {upcomingDeliverables.length > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className={`${display.className} text-base font-bold tracking-tight`}>
                      Due in the next 3 days
                    </h2>
                    <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-2">
                      {upcomingDeliverables.length}
                    </span>
                  </div>
                  <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
                    {upcomingDeliverables.map((task) => {
                      const dueState = deadlineState({
                        dueDate: task.due_date,
                        dueTime: task.due_time,
                        now,
                        today: todayIso,
                      })
                      const countdown =
                        dueState === 'soon'
                          ? deadlineCountdown(dueAt(task.due_date, task.due_time)!, now)
                          : null
                      const timeLabel = formatDueTime(task.due_time)
                      const dueLabel = relativeDay(task.due_date!, todayIso) || formatDate(task.due_date!)
                      return (
                        <li key={task.id} className="flex items-center justify-between gap-3 px-5 py-3">
                          <span className="flex min-w-0 flex-1 items-center gap-2.5">
                            <TaskStatusSelect id={task.id} status={task.status ?? 'todo'} />
                            <Link
                              href={`/projects/${task.project_id}`}
                              className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-control ${focus}`}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium text-ink">{task.title}</span>
                                <span className="block truncate text-xs text-ink-3">
                                  {projectNames.get(task.project_id) ?? 'Project'} · {dueLabel}
                                  {timeLabel ? ` ${timeLabel}` : ''}
                                </span>
                              </span>
                            </Link>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {countdown && (
                              <span className="rounded-chip bg-mango-wash px-2 py-0.5 text-[11px] font-semibold text-mango-deep">
                                {countdown}
                              </span>
                            )}
                            <AddToTodayButton
                              title={task.title}
                              projectId={task.project_id}
                              dueDate={todayIso}
                            />
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}
              {projects.map((project) => {
                const projectTasks = tasksByProject.get(project.id)
                if (!projectTasks || projectTasks.length === 0) return null
                const projectPhases = phasesByProject.get(project.id) ?? []
                const unassigned = projectTasks.filter((task) => !task.phase_id)
                const doneTasks = projectTasks.filter((task) => task.status === 'done').length
                // Finished projects start collapsed — the Focus page stays clean.
                const projectDone = doneTasks === projectTasks.length

                return (
                  <details key={project.id} className={`${card} group overflow-hidden`} open={!projectDone}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 border-b border-line bg-canvas/50 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className="shrink-0 text-ink-4 transition-transform group-open:rotate-180"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                        <Link
                          href={`/projects/${project.id}`}
                          className={`${display.className} truncate text-base font-bold tracking-tight text-ink hover:text-sprout-deep ${focus}`}
                        >
                          {project.name}
                        </Link>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5">
                        <span className="rounded-full bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sprout-deep">
                          {doneTasks}/{projectTasks.length} done
                        </span>
                      </span>
                    </summary>

                    <div className="divide-y divide-line">
                      {projectPhases.map((phase) => {
                        const phaseTasks = projectTasks.filter((task) => task.phase_id === phase.id)
                        if (phaseTasks.length === 0) return null
                        const phaseDone = phaseTasks.filter((task) => task.status === 'done').length
                        const phaseComplete = phaseDone === phaseTasks.length
                        return (
                          <details key={phase.id} className="group/phase" open={!phaseComplete}>
                            <summary className="flex cursor-pointer list-none items-center justify-between border-b border-line bg-canvas/30 px-5 py-2 [&::-webkit-details-marker]:hidden">
                              <span className="flex min-w-0 items-center gap-2">
                                <svg
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                  className="shrink-0 text-ink-4 transition-transform group-open/phase:rotate-180"
                                >
                                  <path d="m6 9 6 6 6-6" />
                                </svg>
                                <span className="truncate text-xs font-semibold uppercase tracking-wide text-ink-2">
                                  {phase.title}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {/* ClickGuard keeps summary clicks from toggling the phase. */}
                                <ClickGuard>
                                  <DueDatePicker
                                    id={phase.id}
                                    dueDate={phase.due_date}
                                    onPick={setPhaseDueDate}
                                    label={`Target date for phase ${phase.title}`}
                                    overdue={Boolean(phase.due_date && phase.due_date < todayIso)}
                                  />
                                </ClickGuard>
                                <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-medium tabular-nums text-ink-3">
                                  {phaseDone}/{phaseTasks.length}
                                </span>
                              </span>
                            </summary>
                            <ul className="divide-y divide-line">
                              {phaseTasks.map((task) => (
                                <DeliverableTaskItem
                                  key={task.id}
                                  task={task}
                                  subtasks={subtasksByTask.get(task.id) ?? []}
                                  todayIso={todayIso}
                                  now={now}
                                />
                              ))}
                            </ul>
                          </details>
                        )
                      })}

                      {unassigned.length > 0 && (
                        <details className="group/phase" open={unassigned.some((t) => t.status !== 'done')}>
                          <summary className="flex cursor-pointer list-none items-center justify-between border-b border-line bg-canvas/30 px-5 py-2 [&::-webkit-details-marker]:hidden">
                            <span className="flex min-w-0 items-center gap-2">
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                                className="shrink-0 text-ink-4 transition-transform group-open/phase:rotate-180"
                              >
                                <path d="m6 9 6 6 6-6" />
                              </svg>
                              <span className="truncate text-xs font-semibold uppercase tracking-wide text-ink-3">
                                Unassigned
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-medium tabular-nums text-ink-3">
                                {unassigned.filter((t) => t.status === 'done').length}/{unassigned.length}
                              </span>
                            </span>
                          </summary>
                          <ul className="divide-y divide-line">
                            {unassigned.map((task) => (
                              <DeliverableTaskItem
                                key={task.id}
                                task={task}
                                subtasks={subtasksByTask.get(task.id) ?? []}
                                todayIso={todayIso}
                                now={now}
                              />
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  </details>
                )
              })}
                </div>
              }
            />
          )
        }
        callSidebar={callSidebar}
        callList={callList}
      />
    </>
  )
}