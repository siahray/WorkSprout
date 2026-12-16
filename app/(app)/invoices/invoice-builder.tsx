'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { taxLines, type Tax } from '@/lib/tax'
import { alertError, btnSecondary, card, focus, input } from '@/lib/ui'
import { DiscardChangesLink } from '@/components/ui/discard-changes'
import { decimalHours, formatPercent, money, nowDateInput } from '@/lib/format'
import { CURRENCIES, normalizeCurrency } from '@/lib/currency'
import { describeRateLine, extraRevisionUnitRate, normalizeRateUnit } from '@/lib/service-rates'
import { isFixedRateProject } from '@/lib/fixed-rate'
import { convertAmounts, convertServiceRate } from './rates/actions'
import { useSubmissionKey } from '@/lib/use-submission-key'
import { display } from '@/lib/fonts'

export type UnbilledGroup = {
  key: string
  taskTitle: string
  projectId: string
  projectName: string
  clientId: string
  minutes: number
  rate: number | null
  entryIds: string[]
}

type ManualLine = { id: string; description: string; quantity: string; unit_rate: string }

export type ServiceRate = {
  id: string
  name: string
  unit: string
  unit_rate: number | string
  currency: string | null
  inclusions?: unknown
  extra_revision_rate?: unknown
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function InvoiceBuilder({
  action,
  clients,
  projects,
  unbilled,
  rates = [],
  taxes,
  initialClientId,
  initialProjectId,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>
  clients: { id: string; name: string; currency: string }[]
  projects: {
    id: string
    name: string
    client_id: string
    service_rate_id?: string | null
    revisions_included?: number | null
    revisions_used?: number
    fixed_rate?: number | string | null
  }[]
  unbilled: UnbilledGroup[]
  rates?: ServiceRate[]
  taxes: Tax[]
  initialClientId?: string
  initialProjectId?: string
}) {
  const [state, formAction] = useActionState(action, {})
  // createInvoice redirects away on success, so the form unmounts and rotation
  // never fires here — but sharing the hook keeps one mechanism, not two.
  const submissionKey = useSubmissionKey(false)
  const initialClient = clients.find((c) => c.id === (initialClientId ?? clients[0]?.id))
  const [clientId, setClientId] = useState(initialClient?.id ?? '')
  const [projectId, setProjectId] = useState(initialProjectId ?? '')
  const [currency, setCurrency] = useState(() => normalizeCurrency(initialClient?.currency))
  const fmt = (value: number | string | null | undefined) => money(value, currency)
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(unbilled.map((g) => [g.key, g.clientId === (initialClientId ?? clients[0]?.id)]))
  )
  const [manual, setManual] = useState<ManualLine[]>([])
  const [ratePick, setRatePick] = useState('')
  const [rateBusy, setRateBusy] = useState(false)
  const [rateError, setRateError] = useState<string | null>(null)
  const [currencyBusy, setCurrencyBusy] = useState(false)
  // Unbilled-time rates are the projects' hourly_rate, denominated in the
  // client's currency. When the invoice currency differs, these hold the
  // converted per-hour rates so the display matches what the server bills.
  const [timeFx, setTimeFx] = useState<Record<string, number>>({})

  const clientProjects = projects.filter((p) => p.client_id === clientId)

  // Unbilled-time rates are the projects' hourly_rate, denominated in the
  // client's currency. When the invoice currency differs, convert them for
  // display — the server applies the same conversion when it prices the
  // lines, so what the user sees is what gets stored. Covers every group of
  // the client so switching projects needs no refetch.
  async function refreshTimeFx(docCurrency: string, forClientId: string) {
    const source = normalizeCurrency(clients.find((c) => c.id === forClientId)?.currency)
    const groups = unbilled.filter((g) => g.clientId === forClientId)
    const rawRates = [...new Set(groups.map((g) => g.rate).filter((r): r is number => r != null))]
    if (docCurrency === source || rawRates.length === 0) {
      setTimeFx({})
      return
    }
    const result = await convertAmounts(source, docCurrency, rawRates)
    if (!result.ok) {
      setTimeFx({})
      setRateError(result.error)
      return
    }
    const converted = new Map(rawRates.map((rate, i) => [rate, result.amounts[i]]))
    setTimeFx(
      Object.fromEntries(
        groups.flatMap((g) => (g.rate != null ? [[g.key, converted.get(g.rate) ?? g.rate]] : [])),
      ),
    )
  }
  const fixedProjects = clientProjects.filter(
    (p) => isFixedRateProject(p) && (!projectId || p.id === projectId)
  )

  const visibleGroups = unbilled.filter(
    (g) => g.clientId === clientId && (!projectId || g.projectId === projectId)
  )

  const timeLines = visibleGroups.filter((g) => selected[g.key])
  const timeRate = (g: UnbilledGroup) => timeFx[g.key] ?? g.rate

  const timeSum = timeLines.reduce(
    (sum, g) => sum + round2(decimalHours(g.minutes) * (timeRate(g) ?? 0)),
    0
  )
  const manualSum = manual.reduce((sum, line) => {
    const q = Number(line.quantity)
    const r = Number(line.unit_rate)
    if (!Number.isFinite(q) || !Number.isFinite(r) || q <= 0) return sum
    return sum + round2(q * r)
  }, 0)
  const subtotal = round2(timeSum + manualSum)

  const taxBreakdown = taxLines(subtotal, taxes)
  const taxAmount = round2(taxBreakdown.reduce((sum, line) => sum + line.amount, 0))
  const total = round2(subtotal + taxAmount)

  const payload = JSON.stringify([
    ...timeLines.map((g) => ({
      kind: 'time',
      description: `${g.projectName} · ${g.taskTitle}`,
      entry_ids: g.entryIds,
    })),
    ...manual
      .filter((line) => Number(line.quantity) > 0 && (line.description || Number(line.unit_rate)))
      .map((line) => ({
        kind: 'manual',
        description: line.description,
        quantity: Number(line.quantity),
        unit_rate: Number(line.unit_rate),
      })),
  ])

  // Every line on the form is denominated in `currency`. Switching currency —
  // via the picker or by changing client — reprices them all through the FX
  // cache so amounts, subtotal and taxes stay in one currency. When no rate
  // exists the switch is refused with an error rather than mixing currencies.
  async function applyCurrency(next: string, forClientId = clientId) {
    const target = normalizeCurrency(next)
    if (target === currency && forClientId === clientId) return
    const amounts = manual.map((line) => {
      const rate = line.unit_rate.trim() === '' ? NaN : Number(line.unit_rate)
      return Number.isFinite(rate) ? rate : 0
    })
    const hasLines = manual.some((line) => line.unit_rate.trim() !== '')
    if (hasLines && target !== currency) {
      setCurrencyBusy(true)
      const result = await convertAmounts(currency, target, amounts)
      setCurrencyBusy(false)
      if (!result.ok) {
        setRateError(result.error)
        return
      }
      setManual((lines) =>
        lines.map((line, i) =>
          line.unit_rate.trim() === '' ? line : { ...line, unit_rate: String(result.amounts[i]) },
        ),
      )
    }
    setCurrency(target)
    setRateError(null)
    void refreshTimeFx(target, forClientId)
  }

  function changeClient(id: string) {
    setClientId(id)
    setProjectId('')
    const client = clients.find((c) => c.id === id)
    if (client) void applyCurrency(normalizeCurrency(client.currency), id)
    setSelected((prev) => {
      const next = { ...prev }
      for (const g of unbilled) next[g.key] = g.clientId === id
      return next
    })
  }

  function toggle(key: string) {
    setSelected((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  function addManual() {
    setManual((lines) => [
      ...lines,
      { id: crypto.randomUUID(), description: '', quantity: '1', unit_rate: '' },
    ])
  }

  function updateManual(id: string, patch: Partial<ManualLine>) {
    setManual((lines) => lines.map((line) => (line.id === id ? { ...line, ...patch } : line)))
  }

  function addFixedFee(project: { name: string; fixed_rate?: number | string | null }) {
    const description = `${project.name} — fixed price`
    const push = (unitRate: number) =>
      setManual((lines) =>
        lines.some((line) => line.description === description)
          ? lines
          : [
              ...lines,
              {
                id: crypto.randomUUID(),
                description,
                quantity: '1',
                unit_rate: String(unitRate),
              },
            ]
      )
    const fixed = Number(project.fixed_rate ?? 0)
    // fixed_rate is denominated in the client's currency — convert when the
    // invoice bills in a different one.
    if (normalizeCurrency(clients.find((c) => c.id === clientId)?.currency) === currency) {
      push(fixed)
      return
    }
    setRateBusy(true)
    void convertAmounts(
      normalizeCurrency(clients.find((c) => c.id === clientId)?.currency),
      currency,
      [fixed],
    )
      .then((result) => {
        if (result.ok) push(result.amounts[0])
        else setRateError(result.error)
      })
      .finally(() => setRateBusy(false))
  }

  function removeManual(id: string) {
    setManual((lines) => lines.filter((line) => line.id !== id))
  }

  // revisionPrice: when set, the line bills extra revision rounds at that
  // per-unit price (the rate card's extra_revision_rate) instead of unit_rate.
  function insertRate(rate: ServiceRate, quantity = 1, revisionPrice: number | null = null) {
    setRateError(null)

    const pushLine = (unitRate: number) => {
      setManual((lines) => [
        ...lines,
        {
          id: crypto.randomUUID(),
          description:
            revisionPrice != null
              ? `${rate.name} — ${quantity} extra revision${quantity === 1 ? '' : 's'}`
              : describeRateLine(rate, quantity),
          quantity: String(quantity),
          unit_rate: String(unitRate),
        },
      ])
      setRatePick('')
    }

    const sourceAmount = revisionPrice ?? Number(rate.unit_rate)
    if (normalizeCurrency(rate.currency) === currency) {
      pushLine(sourceAmount)
      return
    }

    // Cross-currency insert: convert through the server-side FX cache so the
    // line lands in the invoice's currency, never the rate card's.
    setRateBusy(true)
    void convertServiceRate(rate.id, currency, sourceAmount)
      .then((result) => {
        if (result.ok) pushLine(result.unit_rate)
        else setRateError(result.error)
      })
      .finally(() => setRateBusy(false))
  }

  function addManualFromRate() {
    const rate = rates.find((r) => r.id === ratePick)
    if (rate) insertRate(rate)
  }

  const rateById = new Map(rates.map((rate) => [rate.id, rate]))
  const selectedProject = projectId ? clientProjects.find((p) => p.id === projectId) : undefined
  const linkedRate = selectedProject?.service_rate_id
    ? rateById.get(selectedProject.service_rate_id)
    : undefined
  const extraRevisions =
    selectedProject?.revisions_included != null
      ? Math.max(0, (selectedProject.revisions_used ?? 0) - selectedProject.revisions_included)
      : 0

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="lines" value={payload} />
      <input type="hidden" name="submission_key" value={submissionKey} />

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
          <Field label="Project" htmlFor="project_id" hint="Optional — filters unbilled time">
            <select
              id="project_id"
              name="project_id"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className={input}
            >
              <option value="">All projects</option>
              {clientProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Issue date" htmlFor="issue_date">
            <input id="issue_date" name="issue_date" type="date" required defaultValue={nowDateInput()} className={input} />
          </Field>
          <Field label="Due Date" htmlFor="due_date" hint="Optional">
            <input id="due_date" name="due_date" type="date" className={input} />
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

        {linkedRate && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-ink-2">
              <span className="font-medium text-ink">{linkedRate.name}</span> is linked to this project —{' '}
              {money(linkedRate.unit_rate, linkedRate.currency ?? 'PHP')}
              {normalizeRateUnit(linkedRate.unit) !== 'unit'
                ? ` / ${normalizeRateUnit(linkedRate.unit)}`
                : ''}
            </p>
            <button
              type="button"
              onClick={() => insertRate(linkedRate)}
              disabled={rateBusy}
              className={`${btnSecondary} px-3! py-1.5! text-xs`}
            >
              {rateBusy ? 'Adding…' : 'Add to invoice'}
            </button>
          </div>
        )}

        {extraRevisions > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-mango/30 bg-mango-wash/60 px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-ink-2">
              This project is <span className="font-semibold text-ink">{extraRevisions}</span> revision
              {extraRevisions === 1 ? '' : 's'} over its included count.
            </p>
            {linkedRate &&
            (extraRevisionUnitRate(linkedRate) != null ||
              normalizeRateUnit(linkedRate.unit) === 'revision') ? (
              <button
                type="button"
                onClick={() => insertRate(linkedRate, extraRevisions, extraRevisionUnitRate(linkedRate))}
                disabled={rateBusy}
                className={`${btnSecondary} px-3! py-1.5! text-xs`}
              >
                {rateBusy ? 'Adding…' : `Bill ${extraRevisions} extra${extraRevisions === 1 ? '' : 's'}`}
              </button>
            ) : (
              <p className="text-xs text-ink-3">
                Set an extra-revision price on the linked rate-card entry to bill these.
              </p>
            )}
          </div>
        )}
      </section>

      <section className={`${card} p-6`}>
        <div className="flex items-center justify-between">
          <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Unbilled Time</h2>
          <span className="text-sm text-ink-3">{timeLines.length} of {visibleGroups.length} selected</span>
        </div>

        {visibleGroups.length === 0 ? (
          <p className="mt-3 text-sm text-ink-2">
            No unbilled billable time for this {projectId ? 'project' : 'client'}. Track time first, or add a manual line below.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-line">
            {visibleGroups.map((g) => (
              <label key={g.key} className="flex items-center gap-3 py-3">
                <input
                  type="checkbox"
                  checked={Boolean(selected[g.key])}
                  onChange={() => toggle(g.key)}
                  className="h-4 w-4 rounded border-ink-4 text-sprout focus:ring-sprout"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{g.taskTitle}</span>
                  <span className="block text-xs text-ink-3">{g.projectName}</span>
                </span>
                <span className="text-right text-sm tabular-nums text-ink-2">
                  {decimalHours(g.minutes).toFixed(2)} h
                  <span className="block text-xs text-ink-3">
                    {timeRate(g) != null ? `${fmt(timeRate(g))}/hr` : 'No rate'}
                  </span>
                </span>
                <span className="w-24 text-right text-sm font-semibold tabular-nums">
                  {fmt(decimalHours(g.minutes) * (timeRate(g) ?? 0))}
                </span>
              </label>
            ))}
          </div>
        )}
      </section>

      {fixedProjects.length > 0 && (
        <section className={`${card} p-6`}>
          <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Fixed-Price Projects</h2>
          <p className="mt-1 text-sm text-ink-2">
            These bill their flat fee once — tracked time is never billed by the hour.
          </p>

          <div className="mt-4 divide-y divide-line">
            {fixedProjects.map((project) => (
              <div key={project.id} className="flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{project.name}</span>
                  <span className="block text-xs text-ink-3">Fixed price</span>
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {fmt(Number(project.fixed_rate ?? 0))}
                </span>
                <button
                  type="button"
                  onClick={() => addFixedFee(project)}
                  className={`${btnSecondary} px-3! py-1.5! text-xs`}
                >
                  Add to invoice
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={`${card} p-6`}>
        <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Other Items</h2>
        <p className="mt-1 text-sm text-ink-2">Add fixed fees, expenses, or discounts (use a negative rate to subtract).</p>

        <div className="mt-4 space-y-3">
          {manual.map((line) => {
            const q = Number(line.quantity)
            const r = Number(line.unit_rate)
            const amount = Number.isFinite(q) && Number.isFinite(r) ? round2(q * r) : 0
            return (
              <div key={line.id} className="flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Description</span>
                  <input
                    value={line.description}
                    onChange={(event) => updateManual(line.id, { description: event.target.value })}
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
                    onChange={(event) => updateManual(line.id, { quantity: event.target.value })}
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
                    onChange={(event) => updateManual(line.id, { unit_rate: event.target.value })}
                    placeholder="Rate"
                    className={input}
                  />
                </label>
                <span className="w-24 pb-3 text-right text-sm font-semibold tabular-nums">{fmt(amount)}</span>
                <button
                  type="button"
                  onClick={() => removeManual(line.id)}
                  className={`${btnSecondary} px-3! py-2! text-sm`}
                >
                  Remove
                </button>
              </div>
            )
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={addManual} className={btnSecondary}>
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
                onClick={addManualFromRate}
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
        <Field label="Notes" htmlFor="notes" hint="Optional — printed on the invoice">
          <textarea id="notes" name="notes" rows={2} placeholder="Payment terms, thank-you note…" className={`${input} resize-y`} />
        </Field>

        <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">Subtotal</dt>
            <dd className="tabular-nums">{fmt(subtotal)}</dd>
          </div>
          {taxBreakdown.map((tax) => (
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
          <SubmitButton pendingText="Creating…">Create Invoice</SubmitButton>
          <DiscardChangesLink href="/invoices" className={`${btnSecondary} ${focus}`}>
            Cancel
          </DiscardChangesLink>
        </div>
      </section>
    </form>
  )
}
