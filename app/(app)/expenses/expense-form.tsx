'use client'

import { useEffect, useId, useState } from 'react'
import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { createExpense, updateExpense } from './actions'
import { EXPENSE_CADENCES, EXPENSE_CATEGORIES } from '@/lib/expenses'
import { nowDateInput } from '@/lib/format'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'
import { alertError, alertOk, btnMango, btnSecondary, input } from '@/lib/ui'
import type { FormState } from '@/lib/validation'

// The values an existing expense prefills the form with. Amount is passed as
// stored (number or numeric string) and rendered with two decimals below.
export type ExpenseDefaults = {
  id: string
  description: string
  category: string
  amount: number | string
  currency?: string | null
  spent_on: string
  note: string | null
  project_id: string | null
  recurring?: boolean | null
  recurring_cadence?: string | null
}

// Shared by the add and edit modals: same fields, same validation, only the
// server action and the default values differ.
export function ExpenseForm({
  projects,
  expense,
  defaultCurrency = 'PHP',
  onSuccess,
  onCancel,
}: {
  projects: { id: string; name: string }[]
  expense?: ExpenseDefaults
  defaultCurrency?: string
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const [state, formAction, pending] = useActionState(expense ? updateExpense : createExpense, {} as FormState)
  const [recurring, setRecurring] = useState(expense?.recurring ?? false)
  const uid = useId()
  const fieldId = (name: string) => `${uid}-${name}`

  // Close the modal once the server confirms the write. Errors keep it open so
  // the message stays visible next to the fields.
  useEffect(() => {
    if (state.ok) onSuccess?.()
  }, [state, onSuccess])

  return (
    <form action={formAction} aria-busy={pending} className="space-y-5">
      {expense && <input type="hidden" name="id" value={expense.id} />}

      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_140px_120px]">
        <Field label="What was it?" htmlFor={fieldId('description')}>
          <input
            id={fieldId('description')}
            name="description"
            required
            maxLength={200}
            placeholder="Design software subscription"
            defaultValue={expense?.description ?? ''}
            className={`${input} h-12 px-3.5`}
          />
        </Field>
        <Field label="Amount" htmlFor={fieldId('amount')}>
          <input
            id={fieldId('amount')}
            name="amount"
            inputMode="decimal"
            required
            placeholder="0.00"
            defaultValue={expense ? Number(expense.amount).toFixed(2) : ''}
            className={`${input} h-12 px-3.5`}
          />
        </Field>
        <Field label="Currency" htmlFor={fieldId('currency')}>
          <select
            id={fieldId('currency')}
            name="currency"
            defaultValue={normalizeCurrency(expense?.currency ?? defaultCurrency)}
            className={`${input} h-12 px-3.5`}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Date" htmlFor={fieldId('spent_on')}>
          <input
            id={fieldId('spent_on')}
            name="spent_on"
            type="date"
            required
            defaultValue={expense?.spent_on ?? nowDateInput()}
            className={`${input} h-12 px-3.5`}
          />
        </Field>
        <Field label="Category" htmlFor={fieldId('category')}>
          <select
            id={fieldId('category')}
            name="category"
            defaultValue={expense?.category ?? 'Software'}
            className={`${input} h-12 px-3.5`}
          >
            {EXPENSE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-[minmax(0,1.55fr)_minmax(0,.8fr)]">
        <Field
          label="Project"
          htmlFor={fieldId('project_id')}
          hint={projects.length === 0 ? 'Add a project to see project profit' : undefined}
        >
          <select
            id={fieldId('project_id')}
            name="project_id"
            defaultValue={expense?.project_id ?? ''}
            className={`${input} h-12 px-3.5`}
          >
            <option value="">Overhead</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Repeat" htmlFor={fieldId('recurring')}>
          <div className="flex items-end gap-2">
            <input
              id={fieldId('recurring')}
              type="checkbox"
              name="recurring"
              value="on"
              checked={recurring}
              onChange={(event) => setRecurring(event.target.checked)}
              className="mb-3 h-4 w-4 shrink-0 accent-sprout"
            />
            <select
              name="recurring_cadence"
              defaultValue={expense?.recurring_cadence ?? 'monthly'}
              disabled={!recurring}
              aria-label="Repeat every"
              className={`${input} min-w-0 flex-1 px-3.5 py-2.5 disabled:opacity-55`}
            >
              {EXPENSE_CADENCES.map((cadence) => (
                <option key={cadence} value={cadence} className="capitalize">
                  {cadence}
                </option>
              ))}
            </select>
          </div>
        </Field>
      </div>
      {recurring && (
        <p className="-mt-2 rounded-control border border-sprout/20 bg-sprout-wash px-3.5 py-2.5 text-small text-sprout-deep">
          A copy is added automatically each period. Edit this expense to change what future copies look like, or
          uncheck to stop.
        </p>
      )}

      <Field label="Note" htmlFor={fieldId('note')} hint="Optional — receipt reference or what it's for">
        <input
          id={fieldId('note')}
          name="note"
          maxLength={200}
          defaultValue={expense?.note ?? ''}
          className={`${input} h-12 px-3.5`}
        />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      {onCancel ? (
        <div className="flex items-center gap-3 border-t border-line pt-5">
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
          <SubmitButton pendingText={expense ? 'Saving…' : 'Adding…'} className={btnMango}>
            {expense ? 'Save Changes' : 'Add Expense'}
          </SubmitButton>
        </div>
      ) : (
        <SubmitButton pendingText={expense ? 'Saving…' : 'Adding…'} className={btnMango}>
          {expense ? 'Save Changes' : 'Add Expense'}
        </SubmitButton>
      )}
    </form>
  )
}
