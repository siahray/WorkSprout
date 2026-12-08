'use client'

import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { deleteAccount } from './actions'
import { alertError, btnDanger, input } from '@/lib/ui'

// Irreversible: deletes the auth user and every owned row, plus all stored
// files. The type-to-confirm gate matches the blast radius.
export function DangerZone() {
  const [state, action, pending] = useActionState(deleteAccount, {})

  return (
    <form action={action} aria-busy={pending} className="space-y-5">
      <Field
        label='Type "DELETE" to confirm'
        htmlFor="delete_confirm"
        hint="This permanently deletes your account, clients, invoices, files and all data. There is no undo."
      >
        <input
          id="delete_confirm"
          name="confirmation"
          type="text"
          autoComplete="off"
          required
          className={input}
        />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}

      <SubmitButton pendingText="Deleting…" className={btnDanger}>
        Delete my Account
      </SubmitButton>
    </form>
  )
}
