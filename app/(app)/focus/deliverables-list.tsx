import Link from 'next/link'
import { formatDate } from '@/lib/format'
import { deadlineCountdown, deadlineState, dueAt, formatDueTime } from '@/lib/due'
import { card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'
import { relativeDay } from './dates'
import { DeliverableTaskItem, type DeliverableSubtask, type DeliverableTask } from './deliverable-task'
import { setPhaseDueDate } from '../projects/structure-actions'
import { TaskStatusSelect } from '../projects/task-controls'
import { ClickGuard, DueDatePicker } from '../projects/due-date-picker'
import { AddToTodayButton } from './add-to-today'

type PhaseRow = { id: string; title: string; due_date: string | null; project_id: string }
type ProjectRow = { id: string; name: string }

export function DeliverablesList({
  upcomingDeliverables,
  projects,
  tasksByProject,
  phasesByProject,
  subtasksByTask,
  todayIso,
  now,
}: {
  upcomingDeliverables: DeliverableTask[]
  projects: ProjectRow[]
  tasksByProject: Map<string, DeliverableTask[]>
  phasesByProject: Map<string, PhaseRow[]>
  subtasksByTask: Map<string, DeliverableSubtask[]>
  todayIso: string
  now: Date
}) {
  const projectNames = new Map(projects.map((project) => [project.id, project.name]))

  return (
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
  )
}
