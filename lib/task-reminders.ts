// Shared task-deadline notification builder. Both the Focus page (on open) and
// the daily cron feed the same shapes into `notifications`, and the dedupe key
// — one reminder per task, due date, and state — keeps them from double-firing.
//
// Similar reminders are grouped: three overdue tasks in one project produce a
// single "3 tasks overdue in {project}" notification listing them, while tasks
// in different projects still get one notification each. A lone task keeps the
// original single-item wording and per-task dedupe key.

import type { NotificationInput } from '@/lib/notifications'
import { deadlineState, formatDueTime, manilaDate } from '@/lib/due'
import { formatDate } from '@/lib/format'

export type TaskDeadlineRow = {
  id: string
  title: string
  status: string | null
  due_date: string | null
  due_time: string | null
  project_id?: string | null
  project_name?: string | null
}

type ReminderItem = {
  // The task title without its state suffix, for grouped list bodies.
  taskTitle: string
  // What a lone task would have produced on its own.
  single: Omit<NotificationInput, 'userId'>
  memberKey: string
}

const STATE_LABEL: Record<string, string> = {
  'task.overdue': 'overdue',
  'task.due_soon': 'due soon',
  'task.due_today': 'due today',
}

// Compact fingerprint of a group's membership — same members dedupe to the
// same key, a changed set earns a fresh notification.
function memberHash(memberKeys: string[]): string {
  const joined = [...memberKeys].sort().join('|')
  let hash = 5381
  for (let i = 0; i < joined.length; i++) hash = ((hash << 5) + hash + joined.charCodeAt(i)) | 0
  return (hash >>> 0).toString(36)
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

  // Bucket by reminder state, then by project inside each bucket.
  const buckets = new Map<string, Map<string, { projectName: string | null; items: ReminderItem[] }>>()

  for (const row of rows) {
    if (!row.due_date || row.status === 'done') continue

    const state = deadlineState({ dueDate: row.due_date, dueTime: row.due_time, now, today })
    const time = formatDueTime(row.due_time)
    const when = `${formatDate(row.due_date)}${time ? ` at ${time}` : ''}`
    const memberKey = `${row.id}:${row.due_date}`

    let kind: string
    let single: Omit<NotificationInput, 'userId'>

    if (state === 'overdue' || state === 'overdue-recent') {
      kind = 'task.overdue'
      single = {
        kind,
        title: `${row.title} is overdue`,
        body: `Was due ${when}.`,
        href: '/focus',
        dedupeKey: `task.overdue:${memberKey}`,
      }
    } else if (state === 'soon') {
      kind = 'task.due_soon'
      single = {
        kind,
        title: `${row.title} is due soon`,
        body: `Due ${when}.`,
        href: `/focus?day=${row.due_date}`,
        dedupeKey: `task.due_soon:${memberKey}`,
      }
    } else if (row.due_date === today) {
      kind = 'task.due_today'
      single = {
        kind,
        title: `${row.title} is due today`,
        body: time ? `Due at ${time}.` : 'Due today.',
        href: `/focus?day=${row.due_date}`,
        dedupeKey: `task.due_today:${memberKey}`,
      }
    } else {
      continue
    }

    const projectKey = row.project_id ?? 'none'
    const projectName = row.project_name?.trim() || null
    let byProject = buckets.get(kind)
    if (!byProject) {
      byProject = new Map()
      buckets.set(kind, byProject)
    }
    let group = byProject.get(projectKey)
    if (!group) {
      group = { projectName, items: [] }
      byProject.set(projectKey, group)
    }
    group.items.push({ taskTitle: row.title, single, memberKey })
  }

  const out: NotificationInput[] = []
  for (const [kind, byProject] of buckets) {
    const label = STATE_LABEL[kind] ?? 'due'
    for (const [projectKey, group] of byProject) {
      if (group.items.length === 1) {
        out.push({ userId, ...group.items[0].single })
        continue
      }

      const names = group.items.map((i) => i.taskTitle)
      const shown = names.slice(0, 5)
      const rest = names.length - shown.length
      out.push({
        userId,
        kind,
        title: `${names.length} tasks ${label}${group.projectName ? ` in ${group.projectName}` : ''}`,
        body: shown.map((n) => `• ${n}`).join('\n') + (rest > 0 ? `\n• …and ${rest} more` : ''),
        href: '/focus',
        dedupeKey: `${kind}:group:${projectKey}:${memberHash(group.items.map((i) => i.memberKey))}`,
      })
    }
  }

  return out
}
