'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { DiscardChangesLink } from '@/components/ui/discard-changes'
import type { FormState } from '@/lib/validation'
import { taxLines, type Tax } from '@/lib/tax'
import { alertError, btnSecondary, card, focus, input } from '@/lib/ui'
import { formatPercent, money, nowDateInput } from '@/lib/format'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'
import { normalizeRateUnit, rateInclusions } from '@/lib/service-rates'
import { convertAmounts, convertServiceRate } from '../invoices/rates/actions'
import { display } from '@/lib/fonts'

export type QuotationRate = {
  id: string
  name: string
  unit: string
  unit_rate: number | string
  currency: string | null
  inclusions?: unknown
}

type Line = {
  id: string
  description: string
  quantity: string
  unit_rate: string
  inclusions: string[]
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function QuotationForm({
  action,
  clients,
  projects,
  rates = [],
  taxes,
  initial,
  initialClientId,
  initialProjectId,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  clients: { id: string; name: string; currency: string | null }[]
  projects: { id: string; name: string; client_id: string }[]
  rates?: QuotationRate[]
  taxes: Tax[]
  initial?: {
    id: string
    clientId: string
    projectId: string | null
    issueDate: string
    validUntil: string | null
    currency: string
    notes: string | null
    terms: string | null
    items: { description: string; quantity: number; unit_rate: number; inclusions?: string[] }[]
    taxes: Tax[]
  }
  initialClientId?: string
  initialProjectId?: string
}) {
  const [state, formAction] = useActionState(action, {})
  const preClientId = initial?.clientId ?? initialClientId ?? ''
  const preProjectId = initial?.projectId ?? initialProjectId ?? ''
  const initialClient = clients.find((c) => c.id === preClientId)
  const [clientId, setClientId] = useState(preClientId || (initialClient?.id ?? ''))
  const [projectId, setProjectId] = useState(preProjectId)
  const [currency, setCurrency] = useState(() => normalizeCurrency(initial?.currency ?? initialClient?.currency))
  const fmt = (value: number | string | null | undefined) => money(value, currency)

  const [lines, setLines] = useState<Line[]>(
    () =>
      initial?.items.map((i) => ({
        id: crypto.randomUUID(),
        description: i.description,
        quantity: String(i.quantity),
        unit_rate: String(i.unit_rate),
        inclusions: i.inclusions ?? [],
      })) ?? [],
  )
  const [ratePick, setRatePick] = useState('')
  const [rateBusy, setRateBusy] = useState(false)
  const [rateError, setRateError] = useState<string | null>(null)
  const [currencyBusy, setCurrencyBusy] = useState(false)
  const activeTaxes = initial?.taxes ?? taxes

  const clientProjects = projects.filter((p) => p.client_id === clientId)

  const sum = lines.reduce((acc, line) => {
    const q = Number(line.quantity)
    const r = Number(line.unit_rate)
    if (!Number.isFinite(q) || !Number.isFinite(r) || q <= 0) return acc
    return acc + round2(q * r)
  }, 0)
  const subtotal = round2(sum)
  const breakdown = taxLines(subtotal, activeTaxes)
  const taxAmount = round2(breakdown.reduce((s, t) => s + t.amount, 0))
  const total = round2(subtotal + taxAmount)

  const payload = JSON.stringify(
    lines
      .filter((l) => l.description.trim() && Number(l.quantity) > 0)
      .map((l) => ({
        description: l.description.trim(),
        quantity: Number(l.quantity),
        unit_rate: Number(l.unit_rate) || 0,
        inclusions: l.inclusions,
      })),
  )

  // Every line is denominated in `currency`. Switching currency — via the
  // picker or by changing client — reprices them all through the FX cache.
  // When no rate exists the switch is refused rather than mixing currencies.
  async function applyCurrency(next: string) {
    const target = normalizeCurrency(next)
    if (target === currency) {
      setCurrency(target)
      return
    }
    const hasLines = lines.some((line) => line.unit_rate.trim() !== '')
    if (!hasLines) {
      setCurrency(target)
      return
    }
    const amounts = lines.map((line) => {
      const rate = line.unit_rate.trim() === '' ? NaN : Number(line.unit_rate)
      return Number.isFinite(rate) ? rate : 0
    })
    setCurrencyBusy(true)
    const result = await convertAmounts(currency, target, amounts)
    setCurrencyBusy(false)
    if (!result.ok) {
      setRateError(result.error)
      return
    }
    setLines((ls) =>
      ls.map((line, i) =>
        line.unit_rate.trim() === '' ? line : { ...line, unit_rate: String(result.amounts[i]) },
      ),
    )
    setCurrency(target)
    setRateError(null)
  }

  function changeClient(id: string) {
    setClientId(id)
    setProjectId('')
    const client = clients.find((c) => c.id === id)
    if (client) void applyCurrency(normalizeCurrency(client.currency))
  }

  function addLine() {
    setLines((ls) => [
      ...ls,
      { id: crypto.randomUUID(), description: '', quantity: '1', unit_rate: '', inclusions: [] },
    ])
  }

  function updateLine(id: string, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }

  function removeLine(id: string) {
    setLines((ls) => ls.filter((l) => l.id !== id))
  }

  function insertRate(rate: QuotationRate) {
    setRateError(null)
    const push = (unitRate: number) => {
      const unit = normalizeRateUnit(rate.unit)
      setLines((ls) => [
        ...ls,
        {
          id: crypto.randomUUID(),
          description: unit === 'unit' ? rate.name : `${rate.name} (per ${unit})`,
          quantity: '1',
          unit_rate: String(unitRate),
          inclusions: rateInclusions(rate.inclusions),
        },
      ])
      setRatePick('')
    }
    if (normalizeCurrency(rate.currency) === currency) {
      push(Number(rate.unit_rate))
      return
    }
    setRateBusy(true)
    void convertServiceRate(rate.id, currency)
      .then((result) => {
        if (result.ok) push(result.unit_rate)
        else setRateError(result.error)
      })
      .finally(() => setRateBusy(false))
  }

  return (
    <form action={formAction} className="space-y-6">
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="items" value={payload} />
      <input type="hidden" name="taxes" value={JSON.stringify(activeTaxes)} />

      <section className={`${card} space-y-5 p-6`}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Client" htmlFor="client_id">
            <select
              id="client_id"
              name="client_id"
              required
              value={clientId}
              onChange={(event) => changeClient(event.target.value)}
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
          <Field label="Project" htmlFor="project_id" hint="Optional">
            <select
              id="project_id"
              name="project_id"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className={input}
            >
              <option value="">No project</option>
              {clientProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Issue Date" htmlFor="issue_date">
            <input
              id="issue_date"
              name="issue_date"
              type="date"
              required
              defaultValue={initial?.issueDate ?? nowDateInput()}
              className={input}
            />
          </Field>
          <Field label="Valid Until" htmlFor="valid_until" hint="Optional">
            <input id="valid_until" name="valid_until" type="date" defaultValue={initial?.validUntil ?? ''} className={input} />
          </Field>
          <Field label="Currency" htmlFor="currency" hint="Defaults to the client's — switching reprices every line">
            <select
              id="currency"
              name="currency"
              value={currency}
              onChange={(event) => void applyCurrency(event.target.value)}
              disabled={currencyBusy}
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
      </section>

      <section className={`${card} p-6`}>
        <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Line Items</h2>
        <p className="mt-1 text-sm text-ink-2">What you&rsquo;re proposing — packages, hours, deliverables.</p>

        <div className="mt-4 space-y-3">
          {lines.map((line) => {
            const q = Number(line.quantity)
            const r = Number(line.unit_rate)
            const amount = Number.isFinite(q) && Number.isFinite(r) ? round2(q * r) : 0
            return (
              <div key={line.id}>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="min-w-0 flex-1">
                  <span className="sr-only">Description</span>
                  <input
                    value={line.description}
                    onChange={(event) => updateLine(line.id, { description: event.target.value })}
                    placeholder="Description"
                    className={input}
                  />
                </label>
                <label className="w-20">
                  <span className="sr-only">Quantity</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.quantity}
                    onChange={(event) => updateLine(line.id, { quantity: event.target.value })}
                    placeholder="Qty"
                    className={input}
                  />
                </label>
                <label className="w-28">
                  <span className="sr-only">Rate</span>
                  <input
                    type="number"
                    step="0.01"
                    value={line.unit_rate}
                    onChange={(event) => updateLine(line.id, { unit_rate: event.target.value })}
                    placeholder="Rate"
                    className={input}
                  />
                </label>
                <span className="w-24 pb-3 text-right text-sm font-semibold tabular-nums">{fmt(amount)}</span>
                <button type="button" onClick={() => removeLine(line.id)} className={`${btnSecondary} px-3! py-2! text-sm`}>
                  Remove
                </button>
                </div>
                {line.inclusions.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 pl-4 text-xs text-ink-3">
                    {line.inclusions.map((item, i) => (
                      <li key={i} className="list-disc">
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={addLine} className={btnSecondary}>
            Add Line
          </button>
          {rates.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={ratePick}
                onChange={(event) => {
                  setRatePick(event.target.value)
                  setRateError(null)
                }}
                className={`${input} w-auto`}
                aria-label="Pick a rate from your rate card"
              >
                <option value="">From rate card…</option>
                {rates.map((rate) => (
                  <option key={rate.id} value={rate.id}>
                    {rate.name} — {money(rate.unit_rate, rate.currency ?? 'PHP')}
                    {normalizeRateUnit(rate.unit) !== 'unit' ? ` / ${normalizeRateUnit(rate.unit)}` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const rate = rates.find((r) => r.id === ratePick)
                  if (rate) insertRate(rate)
                }}
                disabled={!ratePick || rateBusy}
                className={btnSecondary}
              >
                {rateBusy ? 'Adding…' : 'Add'}
              </button>
              <Link href="/invoices/rates" className={`text-xs font-semibold text-sprout-deep hover:underline ${focus}`}>
                Manage
              </Link>
            </div>
          )}
        </div>
        {rateError && (
          <p role="alert" className={`${alertError} mt-3`}>
            {rateError}
          </p>
        )}
      </section>

      <section className={`${card} space-y-5 p-6`}>
        <Field label="Notes" htmlFor="notes" hint="Optional — shown on the quotation">
          <textarea
            id="notes"
            name="notes"
            rows={2}
            defaultValue={initial?.notes ?? ''}
            placeholder="Scope, assumptions, thank-you note…"
            className={`${input} resize-y`}
          />
        </Field>
        <Field label="Terms" htmlFor="terms" hint="Optional — validity, payment terms, conditions">
          <textarea
            id="terms"
            name="terms"
            rows={2}
            defaultValue={initial?.terms ?? ''}
            placeholder="Valid for 14 days. 50% deposit to start."
            className={`${input} resize-y`}
          />
        </Field>

        <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">Subtotal</dt>
            <dd className="tabular-nums">{fmt(subtotal)}</dd>
          </div>
          {breakdown.map((tax) => (
            <div key={tax.label} className="flex justify-between">
              <dt className="text-ink-2">
                {tax.label} ({formatPercent(tax.rate)})
              </dt>
              <dd className="tabular-nums">{fmt(tax.amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd className={`${display.className} tabular-nums`}>{fmt(total)}</dd>
          </div>
        </dl>

        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pendingText={initial ? 'Saving…' : 'Creating…'}>{initial ? 'Save Changes' : 'Create Quotation'}</SubmitButton>
          <DiscardChangesLink
            href={initial ? `/quotations/${initial.id}` : '/quotations'}
            className={`${btnSecondary} ${focus}`}
          >
            Cancel
          </DiscardChangesLink>
        </div>
      </section>
    </form>
  )
}
