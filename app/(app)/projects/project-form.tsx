"use client"

import { useActionState, useRef, useState } from 'react'
import { Field } from '@/components/ui/field'
import { InclusionEditor } from '@/components/ui/inclusion-editor'
import { SubmitButton } from '@/components/ui/submit-button'
import { DiscardChangesLink } from '@/components/ui/discard-changes'
import type { FormState } from '@/lib/validation'
import { alertError, alertOk, btnGhost, btnSecondary, card, focus, input } from '@/lib/ui'
import { money } from '@/lib/format'
import { mergeInclusions, normalizeRateUnit, rateInclusions, type RateUnit } from '@/lib/service-rates'

export type ProjectDefaults = {
  id?: string
  client_id?: string | null
  name?: string | null
  description?: string | null
  status?: string | null
  hourly_rate?: number | string | null
  fixed_rate?: number | string | null
  service_rate_id?: string | null
  revisions_included?: number | null
  inclusions?: unknown
}

export type RateCardEntry = {
  id: string
  name: string
  unit: string
  unit_rate: number | string
  currency: string | null
  inclusions?: unknown
  revisions_included?: number | string | null
}

// Hourly-ish units prefill the hourly field; everything else is a flat price.
function prefillTarget(unit: string): 'hourly_rate' | 'fixed_rate' {
  const normalized = normalizeRateUnit(unit) as RateUnit
  return normalized === 'hour' ? 'hourly_rate' : 'fixed_rate'
}

export function ProjectForm({
  action,
  clients,
  rates = [],
  defaults = {},
  submitLabel = 'Save project',
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  clients: { id: string; name: string }[]
  rates?: RateCardEntry[]
  defaults?: ProjectDefaults
  submitLabel?: string
  cancelHref: string
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const hourlyRef = useRef<HTMLInputElement>(null)
  const fixedRef = useRef<HTMLInputElement>(null)
  const revisionsRef = useRef<HTMLInputElement>(null)
  const [inclusions, setInclusions] = useState<string[]>(() => rateInclusions(defaults.inclusions))
  const [rateId, setRateId] = useState(defaults.service_rate_id ?? '')
  // Custom pricing is the escape hatch — hidden (but still submitted, prefilled
  // from the rate) while a rate card entry drives the price.
  const [customPricing, setCustomPricing] = useState(false)
  const selectedRate = rates.find((r) => r.id === rateId)
  const showCustomPricing = !rateId || customPricing

  function pickRate(nextRateId: string) {
    setRateId(nextRateId)
    const rate = rates.find((r) => r.id === nextRateId)
    if (!rate) {
      setCustomPricing(true)
      return
    }
    setCustomPricing(false)
    const target = prefillTarget(rate.unit) === 'hourly_rate' ? hourlyRef : fixedRef
    if (target.current) target.current.value = String(rate.unit_rate)
    if (rate.revisions_included != null && revisionsRef.current) {
      revisionsRef.current.value = String(rate.revisions_included)
    }
    setInclusions((rows) => mergeInclusions(rows, rate.inclusions))
  }

  return (
    <form action={formAction} aria-busy={pending} className={`${card} space-y-5 p-6`}>
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Project Name" htmlFor="name">
          <input
            id="name"
            name="name"
            required
            defaultValue={defaults.name ?? ''}
            placeholder="Website redesign"
            className={input}
          />
        </Field>
        <Field label="Client" htmlFor="client_id">
          <select
            id="client_id"
            name="client_id"
            required
            defaultValue={defaults.client_id ?? ''}
            disabled={Boolean(defaults.id)}
            className={input}
          >
            <option value="" disabled>
              Choose a client…
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Description" htmlFor="description" hint="Optional">
        <textarea
          id="description"
          name="description"
          rows={3}
          defaultValue={defaults.description ?? ''}
          placeholder="What is this project about?"
          className={`${input} resize-y`}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={defaults.status ?? 'active'} className={input}>
            <option value="active">Active</option>
            <option value="on_hold">On hold</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
        </Field>
        {rates.length > 0 && (
          <Field
            label="Rate Card"
            htmlFor="service_rate_id"
            hint="Pick a rate to price this project — or set custom pricing below"
          >
            <select
              id="service_rate_id"
              name="service_rate_id"
              value={rateId}
              onChange={(event) => pickRate(event.target.value)}
              className={input}
            >
              <option value="">None</option>
              {rates.map((rate) => (
                <option key={rate.id} value={rate.id}>
                  {rate.name} — {money(rate.unit_rate, rate.currency ?? 'PHP')}
                  {normalizeRateUnit(rate.unit) !== 'unit' ? ` / ${normalizeRateUnit(rate.unit)}` : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Revisions Included" htmlFor="revisions_included" hint="Optional — blank means untracked. Picking a rate card entry can fill this in.">
          <input
            id="revisions_included"
            name="revisions_included"
            ref={revisionsRef}
            type="number"
            min="0"
            step="1"
            defaultValue={defaults.revisions_included != null ? String(defaults.revisions_included) : ''}
            placeholder="e.g. 3"
            className={input}
          />
        </Field>
      </div>

      {/* Hidden, not unmounted — the prefilled values still submit as the
          project's stored rates (a snapshot of the rate at pick time). */}
      <div className={showCustomPricing ? 'grid gap-5 sm:grid-cols-2' : 'hidden'}>
        <Field label="Hourly Rate" htmlFor="hourly_rate" hint="Optional">
          <input
            id="hourly_rate"
            name="hourly_rate"
            ref={hourlyRef}
            type="number"
            min="0"
            step="0.01"
            defaultValue={defaults.hourly_rate != null ? String(defaults.hourly_rate) : ''}
            placeholder="0.00"
            className={input}
          />
        </Field>
        <Field label="Fixed Amount" htmlFor="fixed_rate" hint="Optional">
          <input
            id="fixed_rate"
            name="fixed_rate"
            ref={fixedRef}
            type="number"
            min="0"
            step="0.01"
            defaultValue={defaults.fixed_rate != null ? String(defaults.fixed_rate) : ''}
            placeholder="0.00"
            className={input}
          />
        </Field>
      </div>

      {rateId && !customPricing && selectedRate && (
        <div className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas/60 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-ink-2">
            Priced from <span className="font-medium text-ink">{selectedRate.name}</span> —{' '}
            {money(selectedRate.unit_rate, selectedRate.currency ?? 'PHP')}
            {normalizeRateUnit(selectedRate.unit) !== 'unit'
              ? ` / ${normalizeRateUnit(selectedRate.unit)}`
              : ''}
          </p>
          <button
            type="button"
            onClick={() => setCustomPricing(true)}
            className={`${btnGhost} px-2.5! py-1.5! text-xs`}
          >
            Customize pricing
          </button>
        </div>
      )}

      <Field
        label="What's included"
        htmlFor="inclusion-0"
        hint="Optional — what this engagement covers. Picking a rate card entry adds its inclusions here."
      >
        <InclusionEditor value={inclusions} onChange={setInclusions} />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && <p className={alertOk}>{state.ok}</p>}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SubmitButton>{submitLabel}</SubmitButton>
        <DiscardChangesLink href={cancelHref} className={`${btnSecondary} ${focus}`}>
          Cancel
        </DiscardChangesLink>
      </div>
    </form>
  )
}
