'use client'

import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { alertError, alertOk, btnMango, input } from '@/lib/ui'

export function TodoForm({
  action,
  projects,
  defaultDate,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  projects: { id: string; name: string }[]
  defaultDate: string
}) {
  const [state, formAction, pending] = useActionState(action, {})

  // The parent keys this component by day + list length, so the inputs reset
  // when you switch days or after a to-do is added.
  return (
    <form action={formAction} aria-busy={pending} className="space-y-4">
      <Field label="To-do" htmlFor="todo_title">
        <input
          id="todo_title"
          name="title"
          defaultValue=""
          maxLength={200}
          required
          placeholder="What needs to get done?"
          className={input}
        />
      </Field>

      <div className={`grid gap-3 ${projects.length > 0 ? 'sm:grid-cols-2' : ''}`}>
        <Field label="Date" htmlFor="todo_due_date">
          <input
            id="todo_due_date"
            type="date"
            name="due_date"
            defaultValue={defaultDate}
            className={input}
          />
        </Field>

        {projects.length > 0 && (
          <Field label="Project" htmlFor="todo_project_id">
            <select id="todo_project_id" name="project_id" defaultValue="" className={input}>
              <option value="">No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <SubmitButton pendingText="Adding…" className={`${btnMango} w-full`}>
        Add to-do
      </SubmitButton>
    </form>
  )
}
