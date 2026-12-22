// Recurring expenses: an expense flagged `recurring` is its own template —
// the row is the first occurrence and recurring_next_on schedules the clones.
// Each run inserts one plain expense dated at the due period, deduped by
// automation_period, notifies, then advances the schedule. Unchecking
// "recurring" on the expense (or deleting it) stops future runs; editing the
// row changes what the next clone looks like.
//
// Ordering mirrors the invoice jobs: the expense insert is idempotent via the
// partial unique index on automation_period, the notification dedupes on its
// key, and the schedule advance happens last so a crash anywhere earlier is
// reclaimed into a no-op retry.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { manilaToday, money } from '@/lib/format'
import { advanceCadence } from '@/lib/automations/shared'
import { isExpenseCadence } from '@/lib/expenses'

type RecurringExpenseRow = {
  id: string
  user_id: string
  project_id: string | null
  category: string
  description: string
  amount: number | string
  currency: string | null
  note: string | null
  recurring: boolean
  recurring_cadence: string | null
  recurring_next_on: string | null
}

const SELECT =
  'id, user_id, project_id, category, description, amount, currency, note, recurring, recurring_cadence, recurring_next_on'

export const recurringExpenseJob: Job = {
  kind: 'expense.recurring',

  async findDue(admin) {
    const today = manilaToday()
    const { data, error } = await admin
      .from('expenses')
      .select('id, user_id, recurring_next_on')
      .eq('recurring', true)
      .lte('recurring_next_on', today)

    if (error) throw new Error(`load recurring expenses: ${error.message}`)

    return ((data ?? []) as { id: string; user_id: string; recurring_next_on: string | null }[])
      .filter((row) => row.recurring_next_on)
      .map((row) => ({
        userId: row.user_id,
        periodKey: `recurring-expense:${row.id}:${row.recurring_next_on}`,
        payload: { expenseId: row.id },
      }))
  },

  async handle({ admin, item }) {
    const { expenseId } = item.payload as { expenseId?: string }
    if (!expenseId) return

    // Reload rather than trusting findDue's snapshot: the row may have been
    // un-recurring'd, deleted, or already advanced by a reclaimed run.
    const { data, error } = await admin
      .from('expenses')
      .select(SELECT)
      .eq('id', expenseId)
      .eq('user_id', item.userId)
      .maybeSingle()
    if (error) throw new Error(`load expense: ${error.message}`)

    const row = data as RecurringExpenseRow | null
    if (!row?.recurring || !row.recurring_next_on) return
    if (row.recurring_next_on > manilaToday()) return

    const cadence = isExpenseCadence(row.recurring_cadence) ? row.recurring_cadence : 'monthly'
    const period = `recurring-expense:${row.id}:${row.recurring_next_on}`

    const { error: insertError } = await admin.from('expenses').insert({
      user_id: row.user_id,
      project_id: row.project_id,
      category: row.category,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      spent_on: row.recurring_next_on,
      note: row.note,
      recurring: false,
      automation_period: period,
    })
    // 23505 = this period's clone already exists from a crashed attempt.
    if (insertError && insertError.code !== '23505') {
      throw new Error(`insert expense: ${insertError.message}`)
    }

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'expense.recurring',
      title: `Recurring expense added — ${row.description}`,
      body: `${money(Number(row.amount), row.currency ?? 'PHP')} · ${row.recurring_next_on}`,
      href: '/expenses',
      dedupeKey: `expense.recurring:${period}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)

    // The eq on recurring_next_on guards against advancing a schedule the
    // user re-anchored between findDue and now; a missed advance self-heals
    // next run because the clone insert dedupes.
    const { error: advanceError } = await admin
      .from('expenses')
      .update({ recurring_next_on: advanceCadence(row.recurring_next_on, cadence) })
      .eq('id', row.id)
      .eq('user_id', item.userId)
      .eq('recurring_next_on', row.recurring_next_on)
    if (advanceError) throw new Error(`advance schedule: ${advanceError.message}`)
  },
}
