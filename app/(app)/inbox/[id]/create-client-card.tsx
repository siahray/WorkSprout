'use client'

import { useActionState } from 'react'
import { ActionButton } from '@/components/ui/action-button'
import { SubmitButton } from '@/components/ui/submit-button'
import { createClientFromThread, dismissInboxAction } from '../actions'
import { alertError, btnGhost, btnSecondary, card, input, label } from '@/lib/ui'

export function CreateClientCard({
  threadId,
  actionId,
  suggestedEmail,
}: {
  threadId: string
  actionId: string
  suggestedEmail: string | null
}) {
  const [state, formAction] = useActionState(createClientFromThread, {})

  return (
    <div className={`${card} mb-6 px-5 py-4`}>
      <p className="text-body font-medium text-ink">Link this sender to a client?</p>
      <p className="mt-0.5 text-small text-ink-3">
        Mail from {suggestedEmail ?? 'this sender'} isn&apos;t linked to a client yet.
      </p>
      <form action={formAction} className="mt-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="thread_id" value={threadId} />
        <div className="min-w-48 flex-1">
          <label htmlFor="client-name" className={label}>
            Client name <span className="font-normal text-ink-4">(optional)</span>
          </label>
          <input
            id="client-name"
            name="name"
            type="text"
            className={`${input} mt-1`}
            placeholder={suggestedEmail?.split('@')[0] ?? 'Client name'}
          />
        </div>
        <SubmitButton pendingText="Creating…" className={`${btnSecondary} px-3 py-2! text-sm`}>
          Create client
        </SubmitButton>
        <ActionButton
          action={dismissInboxAction}
          id={actionId}
          pendingText="…"
          className={`${btnGhost} px-3 py-2! text-sm`}
        >
          Dismiss
        </ActionButton>
        {state.error && (
          <p role="alert" className={`${alertError} w-full text-small`}>
            {state.error}
          </p>
        )}
        {state.ok && (
          <p role="status" className="w-full text-small font-medium text-sprout-deep">
            {state.ok}
          </p>
        )}
      </form>
    </div>
  )
}
