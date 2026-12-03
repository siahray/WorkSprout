'use client'

import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { changeEmail } from './actions'
import { alertError, alertOk, input } from '@/lib/ui'

export function EmailForm({ currentEmail }: { currentEmail: string }) {
  const [state, action, pending] = useActionState(changeEmail, {})

  return (
    <form action={action} aria-busy={pending} className="space-y-5">
      <Field label="Current email" htmlFor="current_email_display">
        <input
          id="current_email_display"
          type="email"
          value={currentEmail}
          readOnly
          disabled
          className={input}
        />
      </Field>
      <Field
        label="New email"
        htmlFor="new_email"
        hint="A confirmation link is sent to the new address — nothing changes until it is clicked."
      >
        <input
          id="new_email"
          name="new_email"
          type="email"
          autoComplete="email"
          required
          className={input}
        />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <SubmitButton pendingText="Sending…">Change email</SubmitButton>
    </form>
  )
}
