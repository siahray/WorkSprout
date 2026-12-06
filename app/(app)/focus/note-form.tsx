'use client'

import { useActionState, useEffect } from 'react'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { alertError, btnSecondary, input } from '@/lib/ui'

// Compact one-field jot for the selected day on the To-dos tab.
export function QuickNoteForm({
  action,
  day,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  day: string
}) {
  const [state, formAction, pending] = useActionState(action, {})

  useEffect(() => {
    if (state.ok) {
      const form = document.getElementById('quick-note-form') as HTMLFormElement | null
      form?.reset()
    }
  }, [state.ok])

  return (
    <form id="quick-note-form" action={formAction} aria-busy={pending} className="space-y-2">
      <input type="hidden" name="day" value={day} />
      <textarea
        name="body"
        required
        rows={2}
        maxLength={10000}
        placeholder="Jot a note for this day…"
        className={`${input} resize-y`}
      />
      {state.error && <p className={alertError}>{state.error}</p>}
      <SubmitButton pendingText="Adding…" className={`${btnSecondary} w-full`}>
        Add note
      </SubmitButton>
    </form>
  )
}
