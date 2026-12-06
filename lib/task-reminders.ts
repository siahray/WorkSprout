// Shared task-deadline notification builder. Both the Focus page (on open) and
// the daily cron feed the same shapes into `notifications`, and the dedupe key
// — one reminder per task, due date, and state — keeps them from double-firing.

import type { NotificationInput } from '@/lib/notifications'
import { deadlineState, formatDueTime, manilaDate } from '@/lib/due'
import { formatDate } from '@/lib/format'

export type TaskDeadlineRow = {
  id: string
  title: string
  status: string | null
  due_date: string | null
  due_time: string | null
}

export function taskReminderInputs({
  userId,
  rows,
  now = new Date(),
}: {
  userId: string
  rows: TaskDeadlineRow[]
  now?: Date
}): NotificationInput[] {
  const today = manilaDate(now)
  const out: NotificationInput[] = []

  for (const row of rows) {
    if (!row.due_date || row.status === 'done') continue

    const state = deadlineState({ dueDate: row.due_date, dueTime: row.due_time, now, today })
    const time = formatDueTime(row.due_time)
    const when = `${formatDate(row.due_date)}${time ? ` at ${time}` : ''}`
    const key = `${row.id}:${row.due_date}`

    if (state === 'overdue' || state === 'overdue-recent') {
      out.push({
        userId,
        kind: 'task.overdue',
        title: `${row.title} is overdue`,
        body: `Was due ${when}.`,
        href: '/focus',
        dedupeKey: `task.overdue:${key}`,
      })
    } else if (state === 'soon') {
      out.push({
        userId,
        kind: 'task.due_soon',
        title: `${row.title} is due soon`,
        body: `Due ${when}.`,
        href: `/focus?day=${row.due_date}`,
        dedupeKey: `task.due_soon:${key}`,
      })
    } else if (row.due_date === today) {
      out.push({
        userId,
        kind: 'task.due_today',
        title: `${row.title} is due today`,
        body: time ? `Due at ${time}.` : 'Due today.',
        href: `/focus?day=${row.due_date}`,
        dedupeKey: `task.due_today:${key}`,
      })
    }
  }

  return out
}
