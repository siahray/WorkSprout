'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import type { ProjectOption } from './timer-controls'
import { alertError, alertOk, btnSecondary, card, focus, input } from '@/lib/ui'
import { nowDateInput } from '@/lib/format'

export type EntryDefaults = {
  id?: string
  task_id?: string | null
  date?: string
  start?: string
  end?: string
  note?: string | null
  billable?: boolean
}

export function TimeEntryForm({
  action,
  projects,
  defaults = {},
  submitLabel = 'Log time',
  cancelHref = '/time',
  bare = false,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  projects: ProjectOption[]
  defaults?: EntryDefaults
  submitLabel?: string
  cancelHref?: string
  bare?: boolean
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const withTasks = projects.filter((p) => p.tasks.length > 0)

  return (
    <form action={formAction} aria-busy={pending} className={bare ? 'space-y-5' : `${card} space-y-5 p-6`}>
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)]">
        <div className="space-y-5">
          <Field label="Task" htmlFor="task_id">
            <select id="task_id" name="task_id" required defaultValue={defaults.task_id ?? ''} className={input}>
              <option value="" disabled>
                Choose a task…
              </option>
              {withTasks.map((p) => (
                <optgroup key={p.id} label={`${p.clientName ? `${p.clientName} · ` : ''}${p.name}`}>
                  {p.tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.phaseName ? `${t.phaseName} · ` : ''}
                      {t.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            <div className="lg:col-span-2 xl:col-span-1">
              <Field label="Date" htmlFor="date">
                <input
                  id="date"
                  name="date"
                  type="date"
                  required
                  defaultValue={defaults.date ?? nowDateInput()}
                  className={input}
                />
              </Field>
            </div>
            <Field label="Start" htmlFor="start">
              <input
                id="start"
                name="start"
                type="time"
                required
                defaultValue={defaults.start ?? '09:00'}
                className={input}
              />
            </Field>
            <Field label="End" htmlFor="end">
              <input
                id="end"
                name="end"
                type="time"
                required
                defaultValue={defaults.end ?? '10:00'}
                className={input}
              />
            </Field>
          </div>
        </div>

        <Field
          label="Note"
          htmlFor="note"
          hint="Optional — what did you work on?"
          className="flex h-full flex-col"
        >
          <textarea
            id="note"
            name="note"
            rows={4}
            defaultValue={defaults.note ?? ''}
            placeholder="Describe the work…"
            className={`${input} min-h-[104px] flex-1 resize-y`}
          />
        </Field>
      </div>

      <label className="flex items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          name="billable"
          defaultChecked={defaults.billable ?? true}
          className="h-4 w-4 rounded border-ink-4 text-sprout focus:ring-sprout"
        />
        <span className="font-medium">Billable</span>
        <span className="text-ink-3">— include this time when invoicing</span>
      </label>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className={`${btnSecondary} ${focus}`}>
          Cancel
        </Link>
      </div>
    </form>
  )
}
