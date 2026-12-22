'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { coerceTaxes, extractLateFee } from '@/lib/tax'
import { updateProfileDetails, updateProfileCharges } from './actions'
import { alertError, alertOk, btnSecondary, card, focus, input } from '@/lib/ui'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'

export type ProfileDefaults = {
  full_name?: string | null
  business_name?: string | null
  business_address?: string | null
  business_phone?: string | null
  currency?: string | null
  taxes?: unknown
}

type TaxInput = { id: string; label: string; rate: string }

function toInputTaxes(value: unknown): TaxInput[] {
  return coerceTaxes(value).map((tax) => ({
    id: crypto.randomUUID(),
    label: tax.label,
    rate: String(tax.rate),
  }))
}

// Common Philippine charges, offered as one-click presets. Users can still add
// a custom charge with the "Add charge" button.
const PRESETS: { label: string; rate: number }[] = [
  { label: 'VAT', rate: 12 },
  { label: 'Percentage tax', rate: 3 },
  { label: 'Withholding tax', rate: 5 },
  { label: 'Service fee', rate: 10 },
]

export function SettingsForm({ defaults }: { defaults: ProfileDefaults }) {
  const [detailsState, detailsAction, detailsPending] = useActionState(updateProfileDetails, {})
  const [chargesState, chargesAction, chargesPending] = useActionState(updateProfileCharges, {})
  const [taxes, setTaxes] = useState<TaxInput[]>(() => toInputTaxes(defaults.taxes))
  const [initialLateFee] = useState(() => extractLateFee(defaults.taxes))
  const [lateFeeEnabled, setLateFeeEnabled] = useState(() => initialLateFee !== null)
  const [lateFeeLabel, setLateFeeLabel] = useState(() => initialLateFee?.label ?? 'Late fee')
  const [lateFeeRate, setLateFeeRate] = useState(() => (initialLateFee ? String(initialLateFee.rate) : '5'))

  // Controlled fields: React resets uncontrolled inputs after a form action,
  // which flashed stale defaults before the revalidated props arrived.
  const [fullName, setFullName] = useState(defaults.full_name ?? '')
  const [businessName, setBusinessName] = useState(defaults.business_name ?? '')
  const [businessPhone, setBusinessPhone] = useState(defaults.business_phone ?? '')
  const [businessAddress, setBusinessAddress] = useState(defaults.business_address ?? '')
  const [currency, setCurrency] = useState<string>(normalizeCurrency(defaults.currency))

  const taxesPayload = taxes
    .filter((tax) => tax.label.trim() !== '')
    .map((tax) => ({ label: tax.label.trim(), rate: Number(tax.rate) || 0 }))

  function addTax() {
    setTaxes((rows) => [...rows, { id: crypto.randomUUID(), label: '', rate: '' }])
  }

  function updateTax(id: string, patch: Partial<TaxInput>) {
    setTaxes((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function removeTax(id: string) {
    setTaxes((rows) => rows.filter((row) => row.id !== id))
  }

  function addPreset(preset: { label: string; rate: number }) {
    setTaxes((rows) => {
      if (rows.some((row) => row.label.trim().toLowerCase() === preset.label.toLowerCase())) return rows
      return [...rows, { id: crypto.randomUUID(), label: preset.label, rate: String(preset.rate) }]
    })
  }

  return (
    <div className="space-y-6">
      <form action={detailsAction} aria-busy={detailsPending} className="space-y-6">
      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-lg font-bold tracking-tight">Your details</h2>
          <p className="mt-1 text-sm text-ink-2">Shown on the invoices you send.</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Full Name" htmlFor="full_name">
            <input id="full_name" name="full_name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Juan Dela Cruz" className={input} />
          </Field>
          <Field label="Business Name" htmlFor="business_name" hint="Leave blank to use your name">
            <input id="business_name" name="business_name" value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="Studio Verde" className={input} />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Business Phone" htmlFor="business_phone">
            <input id="business_phone" name="business_phone" value={businessPhone} onChange={(event) => setBusinessPhone(event.target.value)} placeholder="+63 917 000 0000" className={input} />
          </Field>
          <Field label="Address" htmlFor="business_address">
            <textarea id="business_address" name="business_address" rows={2} value={businessAddress} onChange={(event) => setBusinessAddress(event.target.value)} placeholder="Street, city, postal code" className={`${input} resize-y`} />
          </Field>
          <Field
            label="Home Currency"
            htmlFor="currency"
            hint="Totals convert to this — and changing it re-prices every record still in the old currency at today's exchange rate"
          >
            <select id="currency" name="currency" value={currency} onChange={(event) => setCurrency(event.target.value)} className={input}>
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      {detailsState.error && (
        <p role="alert" className={alertError}>
          {detailsState.error}
        </p>
      )}
      {detailsState.ok && <p className={alertOk}>{detailsState.ok}</p>}

      <SubmitButton pendingText="Saving…">Save Details</SubmitButton>
      </form>

      <form action={chargesAction} aria-busy={chargesPending} className="space-y-6">
      <section className={`${card} space-y-5 p-6`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Charges</h2>
            <p className="mt-1 text-sm text-ink-2">
              Add each charge you apply — VAT, percentage tax, or a service fee. They are applied to
              new invoices and snapshotted at creation, so past invoices never change.
            </p>
          </div>
          <button type="button" onClick={addTax} className={`${btnSecondary} shrink-0`}>
            Add Charge
          </button>
        </div>

        <input type="hidden" name="taxes" value={JSON.stringify(taxesPayload)} />

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => addPreset(preset)}
              className={`rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold text-ink-2 transition-colors hover:border-sprout/40 hover:text-sprout-deep ${focus}`}
            >
              {preset.label} · {preset.rate}%
            </button>
          ))}
        </div>

        {taxes.length === 0 ? (
          <p className="text-sm text-ink-3">
            No charges yet. Add one if you charge VAT or a service fee.
          </p>
        ) : (
          <div className="space-y-3">
            {taxes.map((tax) => (
              <div key={tax.id} className="flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Charge label</span>
                  <input
                    value={tax.label}
                    onChange={(event) => updateTax(tax.id, { label: event.target.value })}
                    placeholder="VAT"
                    className={input}
                  />
                </label>
                <label className="w-28">
                  <span className="sr-only">Rate (%)</span>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={tax.rate}
                      onChange={(event) => updateTax(tax.id, { rate: event.target.value })}
                      placeholder="12"
                      className={`${input} pr-7`}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">
                      %
                    </span>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => removeTax(tax.id)}
                  className={`${btnSecondary} px-3! py-2! text-sm`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-4 border-t border-line pt-5">
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="late_fee_enabled"
              checked={lateFeeEnabled}
              onChange={(event) => setLateFeeEnabled(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-ink-4 accent-ink text-sprout focus:ring-sprout"
            />
            <span>
              <span className="font-medium text-ink">Late fee for late payments (optional)</span>
              <span className="block text-xs text-ink-3">
                Never added to new or on-time invoices. Available to apply on an invoice only after
                its due date passes.
              </span>
            </span>
          </label>

          {lateFeeEnabled && (
            <div className="flex flex-wrap items-end gap-3 pl-6">
              <label className="min-w-0 flex-1">
                <span className="mb-1.5 block text-xs font-medium text-ink-2">Late fee label</span>
                <input
                  name="late_fee_label"
                  value={lateFeeLabel}
                  onChange={(event) => setLateFeeLabel(event.target.value)}
                  placeholder="Late fee"
                  maxLength={60}
                  className={input}
                />
              </label>
              <label className="w-32">
                <span className="mb-1.5 block text-xs font-medium text-ink-2">Rate (%)</span>
                <div className="relative">
                  <input
                    name="late_fee_rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={lateFeeRate}
                    onChange={(event) => setLateFeeRate(event.target.value)}
                    placeholder="5"
                    className={`${input} pr-7`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">
                    %
                  </span>
                </div>
              </label>
            </div>
          )}
        </div>
      </section>

      {chargesState.error && (
        <p role="alert" className={alertError}>
          {chargesState.error}
        </p>
      )}
      {chargesState.ok && <p className={alertOk}>{chargesState.ok}</p>}

      <SubmitButton pendingText="Saving…">Save Charges</SubmitButton>
      </form>
    </div>
  )
}
