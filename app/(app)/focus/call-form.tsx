'use client'

import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { createCall, updateCall } from './actions'
import { alertError, alertOk, btnMango, btnSecondary, focus, input } from '@/lib/ui'
import type { FormState } from '@/lib/validation'

const DURATIONS = [15, 30, 45, 60, 90, 120]

export type CallDefaults = {
  id: string
  title: string
  date: string
  time: string
  durationMinutes: number
  clientId: string | null
  location: string | null
  notes: string | null
}

export function CallForm({
  clients,
  defaultDate,
  call,
  onSuccess,
  onCancel,
}: {
  clients: { id: string; name: string }[]
  defaultDate?: string
  call?: CallDefaults
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const editing = Boolean(call)
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      const result = await (editing ? updateCall(prev, formData) : createCall(prev, formData))
      if (result.ok) onSuccess?.()
      return result
    },
    {},
  )

  return (
    <form action={formAction} aria-busy={pending} className="space-y-4">
      {call && <input type="hidden" name="id" value={call.id} />}

      <Field label="Title" htmlFor={call ? `call_title_${call.id}` : 'call_title'}>
        <input
          id={call ? `call_title_${call.id}` : 'call_title'}
          name="title"
          required
          maxLength={200}
          defaultValue={call?.title ?? ''}
          placeholder="Intro Call"
          className={input}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date" htmlFor={call ? `call_date_${call.id}` : 'call_date'}>
          <input
            id={call ? `call_date_${call.id}` : 'call_date'}
            name="call_date"
            type="date"
            required
            defaultValue={call?.date ?? defaultDate ?? ''}
            className={input}
          />
        </Field>
        <Field label="Start time" htmlFor={call ? `call_time_${call.id}` : 'call_time'}>
          <input
            id={call ? `call_time_${call.id}` : 'call_time'}
            name="call_time"
            type="time"
            required
            defaultValue={call?.time ?? '09:00'}
            className={input}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Duration" htmlFor={call ? `call_duration_${call.id}` : 'call_duration'}>
          <select
            id={call ? `call_duration_${call.id}` : 'call_duration'}
            name="duration_minutes"
            defaultValue={String(call?.durationMinutes ?? 30)}
            className={input}
          >
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} minutes
              </option>
            ))}
            {call && !DURATIONS.includes(call.durationMinutes) && (
              <option value={String(call.durationMinutes)}>{call.durationMinutes} minutes</option>
            )}
          </select>
        </Field>
        <Field
          label="Client"
          htmlFor={call ? `call_client_${call.id}` : 'call_client'}
          hint={clients.length === 0 ? 'Add a client to invite them by email' : undefined}
        >
          <select
            id={call ? `call_client_${call.id}` : 'call_client'}
            name="client_id"
            defaultValue={call?.clientId ?? ''}
            className={input}
          >
            <option value="">No client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field
        label="Location or link"
        htmlFor={call ? `call_location_${call.id}` : 'call_location'}
        hint="Optional — a meeting URL or a place"
      >
        <input
          id={call ? `call_location_${call.id}` : 'call_location'}
          name="location"
          defaultValue={call?.location ?? ''}
          placeholder="https://meet.google.com/…"
          className={input}
        />
      </Field>

      <Field
        label="Agenda / notes"
        htmlFor={call ? `call_notes_${call.id}` : 'call_notes'}
        hint="Optional"
      >
        <textarea
          id={call ? `call_notes_${call.id}` : 'call_notes'}
          name="notes"
          rows={editing ? 3 : 2}
          defaultValue={call?.notes ?? ''}
          placeholder="Topics to cover…"
          className={`${input} resize-y`}
        />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && !editing && <p className={alertOk}>{state.ok}</p>}

      {editing ? (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          {onCancel && (
            <button type="button" onClick={onCancel} className={`${btnSecondary} ${focus}`}>
              Cancel
            </button>
          )}
          <SubmitButton pendingText="Saving…" className={btnMango}>
            Save changes
          </SubmitButton>
        </div>
      ) : (
        <SubmitButton pendingText="Scheduling…" className={`${btnMango} w-full`}>
          Schedule call
        </SubmitButton>
      )}
    </form>
  )
}
