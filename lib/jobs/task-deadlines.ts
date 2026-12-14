// Task deadline reminders: the overnight companion to the Focus-page sync.
// It writes the same deduped rows (overdue, due today, due within three hours)
// so the bell already has them when the app opens in the morning.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { manilaDate } from '@/lib/due'
import { taskReminderInputs, type TaskDeadlineRow } from '@/lib/task-reminders'

type TaskRow = TaskDeadlineRow & {
  project_id: string | null
  project:
    | { user_id: string; name: string | null }
    | { user_id: string; name: string | null }[]
    | null
}

export const taskDeadlinesJob: Job = {
  kind: 'task.deadlines',

  async findDue(admin) {
    const now = new Date()
    const tomorrow = manilaDate(new Date(now.getTime() + 86_400_000))

    // One query, grouped by owner: an overdue or due-today task is the only
    // thing that can produce a reminder.
    const { data, error } = await admin
      .from('tasks')
      .select('id, title, status, due_date, due_time, project_id, project:projects!inner(user_id, name)')
      .lte('due_date', tomorrow)
      .neq('status', 'done')
    if (error) throw new Error(`load task deadlines: ${error.message}`)

    const byUser = new Map<string, TaskDeadlineRow[]>()
    for (const row of (data ?? []) as unknown as TaskRow[]) {
      const project = Array.isArray(row.project) ? row.project[0] : row.project
      const userId = project?.user_id
      if (!userId) continue
      const list = byUser.get(userId) ?? []
      list.push({ ...row, project_name: project?.name ?? null })
      byUser.set(userId, list)
    }

    const periodKey = `task.deadlines:${manilaDate(now)}`
    return [...byUser].map(([userId, rows]) => ({ userId, periodKey, payload: { rows } }))
  },

  async handle({ admin, item }) {
    const rows = (item.payload?.rows ?? []) as TaskDeadlineRow[]
    for (const input of taskReminderInputs({ userId: item.userId, rows })) {
      const result = await createNotification(admin, input)
      if (!result.ok) throw new Error(`notification: ${result.error}`)
    }
  },
}
