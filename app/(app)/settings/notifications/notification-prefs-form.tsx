'use client'

import { useActionState, useState } from 'react'
import { SubmitButton } from '@/components/ui/submit-button'
import { NOTIFICATION_GROUPS, type NotificationPrefs } from '@/lib/notifications'
import { alertError, alertOk, card } from '@/lib/ui'
import { updateNotificationPrefs } from '../actions'
import type { FormState } from '@/lib/validation'

export function NotificationPrefsForm({ prefs }: { prefs: NotificationPrefs }) {
  const [state, formAction] = useActionState<FormState, FormData>(updateNotificationPrefs, {})
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NOTIFICATION_GROUPS.map((g) => [g.id, prefs[g.id] !== false])),
  )

  const payload = JSON.stringify(
    Object.fromEntries(NOTIFICATION_GROUPS.filter((g) => !enabled[g.id]).map((g) => [g.id, false])),
  )

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="prefs" value={payload} />

      <section className={`${card} divide-y divide-line`}>
        {NOTIFICATION_GROUPS.map((group) => (
          <label key={group.id} className="flex cursor-pointer items-start gap-4 px-5 py-4 transition-colors hover:bg-canvas/50">
            <input
              type="checkbox"
              checked={enabled[group.id]}
              onChange={(event) => setEnabled((prev) => ({ ...prev, [group.id]: event.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-ink-4 text-sprout focus:ring-sprout"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">{group.label}</span>
              <span className="mt-0.5 block text-xs text-ink-3">{group.description}</span>
            </span>
          </label>
        ))}
      </section>

      <p className="text-xs text-ink-3">
        Muted groups stay in your history but stop appearing in the bell and this page. Turn them back on anytime — nothing is deleted.
      </p>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <SubmitButton pendingText="Saving…">Save Preferences</SubmitButton>
    </form>
  )
}
