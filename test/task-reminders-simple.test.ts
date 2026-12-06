import { describe, expect, test } from 'bun:test'
import { taskReminderInputs, type TaskDeadlineRow } from '../lib/task-reminders'

const now = new Date('2026-12-18T09:00:00+08:00')

const row = (overrides: Partial<TaskDeadlineRow>): TaskDeadlineRow => ({
  id: 'task-1',
  title: 'Draft homepage',
  status: 'todo',
  due_date: '2026-12-18',
  due_time: null,
  ...overrides,
})

describe('taskReminderInputs', () => {
  test('overdue tasks get an overdue notification', () => {
    const [note] = taskReminderInputs({
      userId: 'user-1',
      now,
      rows: [row({ due_date: '2026-12-17' })],
    })
    expect(note.kind).toBe('task.overdue')
    expect(note.title).toBe('Draft homepage is overdue')
    expect(note.body).toBe('Was due Dec 17, 2026.')
    expect(note.href).toBe('/focus')
    expect(note.dedupeKey).toBe('task.overdue:task-1:2026-12-17')
  })

  test('a task due later today is flagged as due today', () => {
    const [note] = taskReminderInputs({
      userId: 'user-1',
      now,
      rows: [row({ due_time: '18:00:00' })],
    })
    expect(note.kind).toBe('task.due_today')
    expect(note.title).toBe('Draft homepage is due today')
    expect(note.body).toBe('Due at 6:00 PM.')
  })

  test('a task due within three hours is flagged as due soon', () => {
    const [note] = taskReminderInputs({
      userId: 'user-1',
      now,
      rows: [row({ due_time: '11:00:00' })],
    })
    expect(note.kind).toBe('task.due_soon')
    expect(note.href).toBe('/focus?day=2026-12-18')
  })

  test('future and completed tasks stay out of the feed', () => {
    expect(
      taskReminderInputs({ userId: 'user-1', now, rows: [row({ due_date: '2026-12-19' })] }),
    ).toEqual([])
    expect(
      taskReminderInputs({ userId: 'user-1', now, rows: [row({ status: 'done', due_time: '11:00:00' })] }),
    ).toEqual([])
    expect(
      taskReminderInputs({ userId: 'user-1', now, rows: [row({ due_date: null })] }),
    ).toEqual([])
  })

  test('a changed due date re-arms the reminder', () => {
    const [note] = taskReminderInputs({
      userId: 'user-1',
      now,
      rows: [row({ due_date: '2026-12-16' })],
    })
    expect(note.dedupeKey).toBe('task.overdue:task-1:2026-12-16')
  })
})
