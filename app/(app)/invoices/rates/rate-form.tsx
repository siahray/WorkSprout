'use client'

import { useActionState, useEffect } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { alertError, alertOk, btnSecondary, card, focus, input } from '@/lib/ui'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'
import { RATE_UNITS, normalizeRateUnit } from '@/lib/service-rates'

export type RateDefaults = {
  id?: string
  name?: string | null
  unit?: string | null
  unit_rate?: number | string | null
  currency?: string | null
}

export function RateForm({
  action,
  defaults = {},
  defaultCurrency = 'PHP',
  submitLabel = 'Save rate',
  onSuccess,
  onCancel,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  defaults?: RateDefaults
  defaultCurrency?: string
  submitLabel?: string
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const [state, formAction, pending] = useActionState(action, {})
  useEffect(() => {
    if (state.ok) onSuccess?.()
  }, [state, onSuccess])

  return (
    <form action={formAction} aria-busy={pending} className={`${card} space-y-5 p-6`}>
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}

      <Field label="Name" htmlFor="name" hint="e.g. Website design, monthly retainer, logo revision">
        <input
          id="name"
          name="name"
          required
          defaultValue={defaults.name ?? ''}
          placeholder="Landing page design"
          className={input}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Rate" htmlFor="unit_rate">
          <input
            id="unit_rate"
            name="unit_rate"
            inputMode="decimal"
            required
            placeholder="0.00"
            defaultValue={defaults.unit_rate != null ? String(defaults.unit_rate) : ''}
            className={input}
          />
        </Field>
        <Field label="Per" htmlFor="unit" hint="What one unit buys">
          <select
            id="unit"
            name="unit"
            defaultValue={normalizeRateUnit(defaults.unit)}
            className={input}
          >
            {RATE_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Currency" htmlFor="currency">
          <select
            id="currency"
            name="currency"
            defaultValue={normalizeCurrency(defaults.currency ?? defaultCurrency)}
            className={input}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SubmitButton>{submitLabel}</SubmitButton>
        {onCancel && (
          <button type="button" onClick={onCancel} className={`${btnSecondary} ${focus}`}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
