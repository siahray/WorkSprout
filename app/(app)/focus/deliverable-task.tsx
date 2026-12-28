import { formatDate } from '@/lib/format'
import { deadlineCountdown, deadlineState, dueAt, formatDueTime } from '@/lib/due'
import { setTaskDueDate, setTaskDueTime } from '../projects/structure-actions'
import { TaskStatusSelect } from '../projects/task-controls'
import { DueDatePicker, DueTimePicker } from '../projects/due-date-picker'
import { AddToTodayButton } from './add-to-today'

export type DeliverableTask = {
  id: string
  title: string
  status: string | null
  project_id: string
  phase_id: string | null
  due_date: string | null
  due_time: string | null
}
export type DeliverableSubtask = { id: string; title: string; status: string | null; project_id: string; parent_task_id: string }

function statusDot(status: string | null): string {
  if (status === 'done') return 'bg-sprout'
  if (status === 'in_progress') return 'bg-mango'
  return 'bg-ink-4/50'
}

export function DeliverableTaskItem({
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
