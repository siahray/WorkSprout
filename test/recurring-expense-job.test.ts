import { test, expect } from 'bun:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { recurringExpenseJob } from '../lib/automations/recurring-expense'
import type { DueItem } from '../lib/jobs/runner'

type Row = Record<string, unknown>

// A purpose-built fake for the job's query shapes: expenses select/insert/
// update and the notifications insert inside createNotification. Filters are
// ignored — each test scripts the single row the job should see.
function fakeAdmin(opts: {
  expense?: Row | null
  dueRows?: Row[]
  selectError?: { message: string } | null
  insertError?: { code?: string; message: string } | null
  advanceError?: { code?: string; message: string } | null
}) {
  const inserts: Row[] = []
  const updates: Row[] = []
  const notifications: Row[] = []

  const expensesQuery = {
    eq: () => expensesQuery,
    lte: () => Promise.resolve({ data: opts.dueRows ?? [], error: opts.selectError ?? null }),
    maybeSingle: async () => ({ data: opts.expense ?? null, error: opts.selectError ?? null }),
  }

  const supabase = {
    from(table: string) {
      if (table === 'expenses') {
        return {
          select: () => expensesQuery,
          insert: (values: Row) => {
            inserts.push(values)
            return Promise.resolve({ error: opts.insertError ?? null })
          },
          update: (values: Row) => {
            updates.push(values)
            return {
              eq: () => ({
                eq: () => ({
                  eq: () => Promise.resolve({ error: opts.advanceError ?? null }),
                }),
              }),
            }
          },
        }
      }
      if (table === 'notifications') {
        return {
          insert: (values: Row) => {
            notifications.push(values)
            return {
              select: () => ({
                single: async () => ({ data: { id: 'n1' }, error: null }),
              }),
            }
          },
        }
      }
      throw new Error(`unexpected table ${table}`)
    },
  }

  return {
    admin: supabase as unknown as SupabaseClient,
    inserts,
    updates,
    notifications,
  }
}

const DUE_EXPENSE: Row = {
  id: 'exp-1',
  user_id: 'user-1',
  project_id: 'proj-1',
  category: 'Software',
  description: 'Figma yearly plan',
  amount: '240.00',
  currency: 'USD',
  note: 'annual seat',
  recurring: true,
  recurring_cadence: 'monthly',
  recurring_next_on: '2020-01-15',
}

function item(expenseId = 'exp-1'): { item: DueItem } {
  return {
    item: {
      userId: 'user-1',
      periodKey: `recurring-expense:${expenseId}:2020-01-15`,
      payload: { expenseId },
    },
  }
}

test('findDue emits one item per due recurring expense', async () => {
  const { admin } = fakeAdmin({
    dueRows: [
      { id: 'exp-1', user_id: 'user-1', recurring_next_on: '2020-01-15' },
      { id: 'exp-2', user_id: 'user-2', recurring_next_on: null },
    ],
  })

  const due = await recurringExpenseJob.findDue(admin)
  expect(due).toEqual([
    {
      userId: 'user-1',
      periodKey: 'recurring-expense:exp-1:2020-01-15',
      payload: { expenseId: 'exp-1' },
    },
  ])
})

test('handle clones the expense, notifies, and advances the schedule', async () => {
  const { admin, inserts, updates, notifications } = fakeAdmin({ expense: DUE_EXPENSE })
  const { item: dueItem } = item()

  await recurringExpenseJob.handle({ admin, item: dueItem })

  expect(inserts).toHaveLength(1)
  expect(inserts[0]).toMatchObject({
    user_id: 'user-1',
    project_id: 'proj-1',
    category: 'Software',
    description: 'Figma yearly plan',
    amount: '240.00',
    currency: 'USD',
    spent_on: '2020-01-15',
    note: 'annual seat',
    recurring: false,
    automation_period: 'recurring-expense:exp-1:2020-01-15',
  })

  expect(notifications).toHaveLength(1)
  expect(notifications[0]).toMatchObject({
    user_id: 'user-1',
    kind: 'expense.recurring',
    dedupe_key: 'expense.recurring:recurring-expense:exp-1:2020-01-15',
  })

  expect(updates).toEqual([{ recurring_next_on: '2020-02-15' }])
})

test('handle skips an expense whose next run is still in the future', async () => {
  const { admin, inserts, updates, notifications } = fakeAdmin({
    expense: { ...DUE_EXPENSE, recurring_next_on: '2999-01-01' },
  })
  const { item: dueItem } = item()

  await recurringExpenseJob.handle({ admin, item: dueItem })

  expect(inserts).toHaveLength(0)
  expect(updates).toHaveLength(0)
  expect(notifications).toHaveLength(0)
})

test('handle skips an expense that is no longer recurring', async () => {
  const { admin, inserts } = fakeAdmin({ expense: { ...DUE_EXPENSE, recurring: false } })
  const { item: dueItem } = item()

  await recurringExpenseJob.handle({ admin, item: dueItem })

  expect(inserts).toHaveLength(0)
})

test('a duplicate-period insert (23505) still notifies and advances', async () => {
  const { admin, updates, notifications } = fakeAdmin({
    expense: DUE_EXPENSE,
    insertError: { code: '23505', message: 'duplicate key value' },
  })
  const { item: dueItem } = item()

  await recurringExpenseJob.handle({ admin, item: dueItem })

  expect(notifications).toHaveLength(1)
  expect(updates).toEqual([{ recurring_next_on: '2020-02-15' }])
})

test('a real insert failure throws before the schedule advances', async () => {
  const { admin, updates } = fakeAdmin({
    expense: DUE_EXPENSE,
    insertError: { code: 'XX000', message: 'connection reset' },
  })
  const { item: dueItem } = item()

  await expect(recurringExpenseJob.handle({ admin, item: dueItem })).rejects.toThrow('insert expense')
  expect(updates).toHaveLength(0)
})
