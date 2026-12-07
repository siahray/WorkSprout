'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { alertError, alertOk, card, input } from '@/lib/ui'
import type { FormState } from '@/lib/validation'

export type AnnouncementClient = { id: string; name: string; company: string | null; email: string | null }

export function AnnouncementForm({
  action,
  clients,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  clients: AnnouncementClient[]
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const [audience, setAudience] = useState<'all' | 'selected'>('all')

  return (
    <form action={formAction} aria-busy={pending} className={`${card} space-y-5 p-6`}>
      <div>
        <h2 className="text-base font-bold tracking-tight text-ink">New Announcement</h2>
        <p className="mt-0.5 text-sm text-ink-3">
          Clients will see this notice at the top of their portal.
        </p>
      </div>

      <Field label="Title" htmlFor="announcement-title">
        <input
          id="announcement-title"
          name="title"
          required
          maxLength={200}
          placeholder="e.g. Office closed next Monday"
          className={input}
        />
      </Field>

      <Field
        label="Message"
        htmlFor="announcement-body"
        hint="Keep it clear and brief."
      >
        <textarea
          id="announcement-body"
          name="body"
          required
          rows={4}
          maxLength={5000}
          placeholder="What do your clients need to know?"
          className={`${input} resize-y`}
        />
      </Field>

      <Field
        label="Ends"
        htmlFor="announcement-ends"
        hint="Optional — Manila time. Leave blank to keep it until you archive it."
      >
        <input
          id="announcement-ends"
          name="ends_at"
          type="datetime-local"
          className={input}
        />
      </Field>

      <fieldset>
        <legend className="text-small font-medium text-ink-2">Send to</legend>
        <div className="mt-2 grid grid-cols-2 gap-2.5">
          {(
            [
              { value: 'all', label: `All Clients (${clients.length})` },
              { value: 'selected', label: 'Choose Clients' },
            ] as const
          ).map((option) => {
            const active = audience === option.value
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer items-center gap-2.5 rounded-control border px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'border-ink bg-ink text-white'
                    : 'border-line-strong bg-panel text-ink-2 hover:border-ink-4 hover:text-ink'
                }`}
              >
                <input
                  type="radio"
                  name="audience"
                  value={option.value}
                  checked={active}
                  onChange={() => setAudience(option.value)}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${active ? 'bg-mango' : 'bg-line-strong'}`}
                />
                {option.label}
              </label>
            )
          })}
        </div>

        {audience === 'selected' && (
          <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-control border border-line bg-canvas/50 p-2">
            {clients.map((client) => (
              <li key={client.id}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-body text-ink transition-colors hover:bg-panel">
                  <input
                    type="checkbox"
                    name="client_ids"
                    value={client.id}
                    className="h-4 w-4 accent-sprout"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{client.name}</span>
                    {(client.company || client.email) && (
                      <span className="block truncate text-xs text-ink-3">
                        {[client.company, client.email].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <div className="pt-1">
        <SubmitButton pendingText="Sending…">Publish Announcement</SubmitButton>
      </div>
    </form>
  )
}
