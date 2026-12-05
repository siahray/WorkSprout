import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { formatDate, nowDateInput } from '@/lib/format'
import { PageHeader } from '@/components/ui/page-header'
import { btnSecondary, card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'
import { Calendar, type CalendarCell } from './calendar'
import { FocusTabs } from './focus-tabs'
import { TodoForm } from './todo-form'
import { TodoItem, type TodoItemData } from './todo-item'
import { SubtaskStatusSelect, TaskStatusSelect } from '../projects/task-controls'
import { AddToTodayButton } from './add-to-today'
import { CallForm } from './call-form'
import { CallItem } from './call-item'
import { callManilaDate, mapCallRow, type CallRow } from '@/lib/call'
import { createTodo, deleteTodo, toggleTodo } from './actions'

export const metadata: Metadata = {
  title: 'Focus · WorkSprout',
}

const MONTH_RE = /^(\d{4})-(\d{2})$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

type DeliverableTask = { id: string; title: string; status: string | null; project_id: string; phase_id: string | null }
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
}: {
  task: DeliverableTask
  subtasks: DeliverableSubtask[]
  todayIso: string
}) {
  return (
    <li className="px-5 py-3.5 transition-colors hover:bg-canvas/50">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${statusDot(task.status)}`} aria-hidden="true" />
          <span
            className={`min-w-0 truncate text-sm font-medium ${
              task.status === 'done' ? 'text-ink-3 line-through' : 'text-ink'
            }`}
          >
            {task.title}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {task.status !== 'done' && (
            <AddToTodayButton title={task.title} projectId={task.project_id} dueDate={todayIso} />
          )}
          <TaskStatusSelect id={task.id} status={task.status ?? 'todo'} />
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
                <SubtaskStatusSelect id={subtask.id} status={subtask.status ?? 'todo'} />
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

function summarize(rows: { due_date: string; completed_at: string | null }[]): Map<string, { total: number; done: number }> {
  const stats = new Map<string, { total: number; done: number }>()
  for (const row of rows) {
    const s = stats.get(row.due_date) ?? { total: 0, done: 0 }
    s.total += 1
    if (row.completed_at) s.done += 1
    stats.set(row.due_date, s)
  }
  return stats
}

function FocusStat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent: string }) {
  return (
    <div className={`${card} relative overflow-hidden p-5`}>
      <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} aria-hidden="true" />
      <p className="text-meta font-medium text-ink-3">{label}</p>
      <p className={`${display.className} mt-2 text-[1.75rem] font-extrabold leading-none tabular-nums`}>{value}</p>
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
  const historyStartIso = addDaysIso(todayIso, -366)

  const [monthRes, dayRes, historyRes, projectsRes, phasesRes, tasksRes, subtasksRes, clientsRes, callsRes] =
    await Promise.all([
      supabase
        .from('todos')
        .select('due_date, completed_at')
        .eq('user_id', userId)
        .gte('due_date', monthStartIso)
        .lte('due_date', monthEndIso),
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
      supabase.from('projects').select('id, name').order('name', { ascending: true }),
      supabase
        .from('phases')
        .select('id, title, position, project_id')
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('tasks')
        .select('id, title, status, project_id, phase_id')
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
      supabase.from('clients').select('id, name').is('archived_at', null).order('name', { ascending: true }),
      supabase
        .from('calls')
        .select(
          'id, title, scheduled_at, duration_minutes, location, notes, status, client_id, invited_at, invited_to, public_token, client:clients(name, email)',
        )
        .order('scheduled_at', { ascending: true }),
    ])

  const clients = (clientsRes.data ?? []) as { id: string; name: string }[]
  const calls = ((callsRes.data ?? []) as unknown as CallRow[]).map(mapCallRow)
  const callDates = new Set<string>()
  for (const call of calls) {
    if (call.status !== 'cancelled') {
      const date = callManilaDate(call.scheduledAt)
      if (date) callDates.add(date)
    }
  }

  // --- Calendar grid (Sunday-first) with per-day to-do + call markers.
  const cells: (CalendarCell | null)[] = []
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  for (let i = 0; i < lead; i += 1) cells.push(null)
  for (let d = 1; d <= daysInMonth(y, m); d += 1) {
    const iso = `${monthIso}-${pad(d)}`
    cells.push({
      day: d,
      iso,
      href: `/focus?month=${monthIso}&day=${iso}`,
      status: 'none',
      hasCalls: callDates.has(iso),
      isToday: iso === todayIso,
      isSelected: iso === dayIso,
    })
  }

  const monthStats = summarize((monthRes.data ?? []) as { due_date: string; completed_at: string | null }[])
  for (const cell of cells) {
    if (!cell) continue
    const s = monthStats.get(cell.iso)
    if (s) cell.status = s.total === s.done ? 'won' : 'partial'
  }

  // --- Streaks from up to a year of history (a day is won when all its to-dos are done).
  const historyStats = summarize((historyRes.data ?? []) as { due_date: string; completed_at: string | null }[])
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
  const tasks = (tasksRes.data ?? []) as DeliverableTask[]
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
        <Link href="/focus" className={`${btnSecondary} ${focus}`}>
          Today
        </Link>
      </PageHeader>

      <FocusTabs
        dayTotal={dayTotal}
        deliverableCount={deliverableCount}
        callCount={dayCalls.length}
        stats={
          <div className="grid gap-4 sm:grid-cols-3">
            <FocusStat
              label="Current Streak"
              value={currentStreak > 0 ? `${currentStreak} day${currentStreak === 1 ? '' : 's'}` : '—'}
              accent="bg-sprout"
            />
            <FocusStat
              label="Best Streak"
              value={bestStreak > 0 ? `${bestStreak} day${bestStreak === 1 ? '' : 's'}` : '—'}
              accent="bg-mango"
            />
            <FocusStat label="Days Won" value={String(wonThisMonth)} hint="this month" accent="bg-ink/25" />
          </div>
        }
        calendar={<Calendar label={monthLabel(y, m)} prevHref={prevHref} nextHref={nextHref} cells={cells} />}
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
          <section>
            <div className="flex items-center justify-between gap-2">
              <h2 className={`${display.className} text-base font-bold tracking-tight`}>
                To-dos on {formatDate(dayIso)}
              </h2>
              <span className="rounded-full bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sprout-deep">
                {dayDone}/{dayTotal}
              </span>
            </div>
            {dayRows.length === 0 ? (
              <div className={`${card} mt-3 px-5 py-8 text-center text-sm text-ink-3`}>
                Nothing scheduled for this day. Add your first to-do beside the calendar.
              </div>
            ) : (
              <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
                {dayRows.map((todo) => (
                  <TodoItem key={todo.id} todo={todo} toggleAction={toggleTodo} deleteAction={deleteTodo} />
                ))}
              </ul>
            )}
          </section>
        }
        deliverablesList={
          deliverableCount === 0 ? (
            <div className={`${card} px-5 py-12 text-center text-sm text-ink-3`}>
              No project deliverables yet. Add tasks inside a project and they will show up here.
            </div>
          ) : (
            <div className="space-y-6">
              {projects.map((project) => {
                const projectTasks = tasksByProject.get(project.id)
                if (!projectTasks || projectTasks.length === 0) return null
                const projectPhases = phasesByProject.get(project.id) ?? []
                const unassigned = projectTasks.filter((task) => !task.phase_id)
                const doneTasks = projectTasks.filter((task) => task.status === 'done').length

                return (
                  <section key={project.id} className={`${card} overflow-hidden`}>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-canvas/50 px-5 py-3.5">
                      <Link
                        href={`/projects/${project.id}`}
                        className={`${display.className} text-base font-bold tracking-tight text-ink hover:text-sprout-deep ${focus}`}
                      >
                        {project.name}
                      </Link>
                      <span className="rounded-full bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sprout-deep">
                        {doneTasks}/{projectTasks.length} done
                      </span>
                    </div>

                    <div className="divide-y divide-line">
                      {projectPhases.map((phase) => {
                        const phaseTasks = projectTasks.filter((task) => task.phase_id === phase.id)
                        if (phaseTasks.length === 0) return null
                        return (
                          <div key={phase.id}>
                            <div className="flex items-center justify-between border-b border-line bg-canvas/30 px-5 py-2">
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-2">
                                {phase.title}
                              </h3>
                              <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-medium tabular-nums text-ink-3">
                                {phaseTasks.length}
                              </span>
                            </div>
                            <ul className="divide-y divide-line">
                              {phaseTasks.map((task) => (
                                <DeliverableTaskItem
                                  key={task.id}
                                  task={task}
                                  subtasks={subtasksByTask.get(task.id) ?? []}
                                  todayIso={todayIso}
                                />
                              ))}
                            </ul>
                          </div>
                        )
                      })}

                      {unassigned.length > 0 && (
                        <div>
                          <div className="flex items-center justify-between border-b border-line bg-canvas/30 px-5 py-2">
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                              Unassigned
                            </h3>
                            <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-medium tabular-nums text-ink-3">
                              {unassigned.length}
                            </span>
                          </div>
                          <ul className="divide-y divide-line">
                            {unassigned.map((task) => (
                              <DeliverableTaskItem
                                key={task.id}
                                task={task}
                                subtasks={subtasksByTask.get(task.id) ?? []}
                                todayIso={todayIso}
                              />
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </section>
                )
              })}
            </div>
          )
        }
        callSidebar={callSidebar}
        callList={callList}
      />
    </>
  )
}