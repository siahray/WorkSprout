'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { Field } from '@/components/ui/field'
import { InclusionEditor } from '@/components/ui/inclusion-editor'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { alertError, btnSecondary, card, focus, input } from '@/lib/ui'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'
import { RATE_UNITS, normalizeRateUnit } from '@/lib/service-rates'

export type RateDefaults = {
  id?: string
  name?: string | null
  unit?: string | null
  unit_rate?: number | string | null
  currency?: string | null
  inclusions?: unknown
  revisions_included?: number | string | null
  extra_revision_rate?: number | string | null
}

export function RateForm({
  action,
  defaults = {},
  defaultCurrency = 'PHP',
  submitLabel = 'Save Rate',
  cancelHref = '/invoices/rates',
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  defaults?: RateDefaults
  defaultCurrency?: string
  submitLabel?: string
  cancelHref?: string
}) {
  const [state, formAction, pending] = useActionState(action, {})

  return (
    <form action={formAction} aria-busy={pending} className={`${card} space-y-5 p-6`}>
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}

      <Field label="Name" htmlFor="name" hint="e.g. Website design, monthly retainer, logo revision">
        <input
          id="name"
          name="name"
          required
          defaultValue={defaults.name ?? ''}
          placeholder="Landing Page Design"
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

      <div className="grid gap-5 sm:grid-cols-3">
        <Field
          label="Revisions included"
          htmlFor="revisions_included"
          hint="Optional — how many revision rounds the price covers"
        >
          <input
            id="revisions_included"
            name="revisions_included"
            type="number"
            min="0"
            max="100"
            step="1"
            defaultValue={
              defaults.revisions_included != null ? String(defaults.revisions_included) : ''
            }
            placeholder="e.g. 3"
            className={input}
          />
        </Field>
        <Field
          label="Extra revision price"
          htmlFor="extra_revision_rate"
          hint="Optional — per extra round, in this rate's currency"
        >
          <input
            id="extra_revision_rate"
            name="extra_revision_rate"
            inputMode="decimal"
            min="0"
            step="0.01"
            defaultValue={
              defaults.extra_revision_rate != null ? String(defaults.extra_revision_rate) : ''
            }
            placeholder="0.00"
            className={input}
          />
        </Field>
      </div>

      <Field
        label="What's included"
        htmlFor="inclusion-0"
        hint="Optional — what this package covers. Shows as bullets on quotations and in the line text on invoices."
      >
        <InclusionEditor initial={defaults.inclusions} />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className={`${btnSecondary} ${focus}`}>
          Cancel
        </Link>
      </div>
    </form>
  )
}
