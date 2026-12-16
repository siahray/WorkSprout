'use client'

import { useActionState, useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { createRecurringInvoice, updateRecurringInvoice } from './actions'
import { money } from '@/lib/format'
import { normalizeCurrency } from '@/lib/currency'
import { describeRateLine, normalizeRateUnit } from '@/lib/service-rates'
import { alertError, alertOk, btnGhost, btnMango, btnSecondary, input, label } from '@/lib/ui'

export type RecurringRate = {
  id: string
  name: string
  unit: string
  unit_rate: number | string
  currency: string | null
  inclusions?: unknown
}

export type RecurringDefaults = {
  id: string
  label: string
  clientId: string
  projectId: string | null
  cadence: string
  nextRunOn: string
  lines: {
    description: string
    quantity: number
    unit_rate: number
    rate_id?: string
    rate_currency?: string | null
  }[]
  autoSend?: boolean
}

type LineRow = {
  description: string
  quantity: string
  unit_rate: string
  rateId?: string
  rateCurrency?: string | null
}

const EMPTY_LINE: LineRow = { description: '', quantity: '1', unit_rate: '' }

export function RecurringForm({
  template,
  clients,
  projects,
  rates = [],
  onSuccess,
  onCancel,
}: {
  template?: RecurringDefaults
  clients: { id: string; name: string; currency?: string | null }[]
  projects: { id: string; name: string; clientId: string }[]
  rates?: RecurringRate[]
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const [state, formAction, pending] = useActionState(
    template ? updateRecurringInvoice : createRecurringInvoice,
    {},
  )
  const uid = useId()
  const fieldId = (name: string) => `${uid}-${name}`

  const [lines, setLines] = useState<LineRow[]>(
    template?.lines.length
      ? template.lines.map((l) => ({
          description: l.description,
          quantity: String(l.quantity),
          unit_rate: String(l.unit_rate),
          rateId: l.rate_id,
          rateCurrency: l.rate_currency ?? null,
        }))
      : [EMPTY_LINE],
  )
  const [clientId, setClientId] = useState(template?.clientId ?? '')
  const [ratePick, setRatePick] = useState('')

  useEffect(() => {
    if (state.ok) onSuccess?.()
  }, [state, onSuccess])

  const setLine = (index: number, patch: Partial<LineRow>) =>
    setLines((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const clientProjects = projects.filter((p) => p.clientId === clientId)
  const clientCurrency = normalizeCurrency(
    clients.find((c) => c.id === clientId)?.currency,
  )

  // Rate lines store a reference, not a price — the draft job resolves the
  // rate card's current price (FX-converted to the client's currency) each
  // run. unit_rate/rate_currency are only the fallback if the rate is deleted.
  function insertRate(rate: RecurringRate) {
    setLines((rows) => [
      ...rows,
      {
        description: describeRateLine(rate),
        quantity: '1',
        unit_rate: String(Number(rate.unit_rate)),
        rateId: rate.id,
        rateCurrency: normalizeCurrency(rate.currency),
      },
    ])
    setRatePick('')
  }

  return (
    <form action={formAction} aria-busy={pending} className="space-y-4">
      {template && <input type="hidden" name="id" value={template.id} />}
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(
          lines
            .filter((l) => l.description.trim() || Number(l.quantity) > 0)
            .map((l) => ({
              description: l.description.trim(),
              quantity: Number(l.quantity) || 0,
              unit_rate: Number(l.unit_rate) || 0,
              ...(l.rateId ? { rate_id: l.rateId, rate_currency: l.rateCurrency ?? null } : {}),
            })),
        )}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={fieldId('label')} hint='e.g. "Monthly retainer"'>
          <input
            id={fieldId('label')}
            name="label"
            type="text"
            required
            maxLength={120}
            defaultValue={template?.label ?? ''}
            className={input}
          />
        </Field>
        <Field label="Client" htmlFor={fieldId('client_id')}>
          <select
            id={fieldId('client_id')}
            name="client_id"
            required
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className={input}
          >
            <option value="" disabled>
              Choose a client
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cadence" htmlFor={fieldId('cadence')}>
          <select
            id={fieldId('cadence')}
            name="cadence"
            required
            defaultValue={template?.cadence ?? 'monthly'}
            className={input}
          >
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </Field>
        <Field label="First run date" htmlFor={fieldId('next_run_on')} hint="A draft is created on this date, then each cadence.">
          <input
            id={fieldId('next_run_on')}
            name="next_run_on"
            type="date"
            required
            defaultValue={template?.nextRunOn ?? ''}
            className={input}
          />
        </Field>
        <Field label="Project (optional)" htmlFor={fieldId('project_id')} hint="Links generated invoices to a project.">
          <select
            id={fieldId('project_id')}
            name="project_id"
            defaultValue={template?.projectId ?? ''}
            className={input}
          >
            <option value="">None</option>
            {clientProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-canvas/60 px-4 py-3">
        <input
          type="checkbox"
          name="auto_send"
          defaultChecked={template?.autoSend ?? false}
          className="mt-0.5 h-4 w-4 shrink-0 accent-sprout"
        />
        <span>
          <span className="block text-sm font-medium text-ink">Email each draft automatically</span>
          <span className="mt-0.5 block text-xs text-ink-3">
            Skip the review step — each scheduled invoice is emailed to the client as soon as it&rsquo;s
            created. Requires email sending to be configured and the client to have an email address;
            otherwise it stays a draft. Also needs &ldquo;Email drafts automatically&rdquo; in{' '}
            <Link href="/settings/automation" className="font-medium text-sprout-deep underline-offset-2 hover:underline">
              automation settings
            </Link>
            .
          </span>
        </span>
      </label>

      <div>
        <p className={label}>Lines</p>
        <p className="mt-0.5 text-meta">What each generated invoice contains — same lines every run.</p>
        <div className="mt-2 space-y-2">
          {lines.map((line, index) => (
            <div key={index}>
              <div className="grid grid-cols-[1fr_5rem_7rem_auto] items-center gap-2">
                <input
                  type="text"
                  value={line.description}
                  onChange={(e) => setLine(index, { description: e.target.value })}
                  placeholder="Retainer — December"
                  maxLength={200}
                  disabled={Boolean(line.rateId)}
                  title={line.rateId ? 'From your rate card — edit the rate to change it' : undefined}
                  className={input}
                  aria-label={`Line ${index + 1} description`}
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.quantity}
                  onChange={(e) => setLine(index, { quantity: e.target.value })}
                  className={input}
                  aria-label={`Line ${index + 1} quantity`}
                />
                {line.rateId ? (
                  <span className="px-1 text-xs text-ink-3" title="Price comes from the rate card at draft time">
                    rate card
                  </span>
                ) : (
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unit_rate}
                    onChange={(e) => setLine(index, { unit_rate: e.target.value })}
                    placeholder="Rate"
                    className={input}
                    aria-label={`Line ${index + 1} rate`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setLines((rows) => rows.filter((_, i) => i !== index))}
                  disabled={lines.length === 1}
                  className={`${btnGhost} px-2! py-1! text-xs`}
                  aria-label={`Remove line ${index + 1}`}
                >
                  Remove
                </button>
              </div>
              {line.rateId && line.rateCurrency && (
                <p className="mt-0.5 text-xs text-ink-3">
                  Linked to your rate card — each draft bills the current price
                  {line.rateCurrency !== clientCurrency ? ` (converts ${line.rateCurrency} → ${clientCurrency})` : ''}.
                </p>
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setLines((rows) => [...rows, EMPTY_LINE])}
          className={`mt-2 ${btnGhost} px-2! py-1! text-xs`}
        >
          Add line
        </button>
        {rates.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={ratePick}
              onChange={(event) => setRatePick(event.target.value)}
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
              disabled={!ratePick || !clientId}
              className={btnSecondary}
            >
              Add rate
            </button>
            <span className="text-xs text-ink-3">
              Bills the rate card&rsquo;s current price in {clientId ? clientCurrency : 'the client currency'} — converts if the rate uses another.
            </span>
          </div>
        )}
      </div>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && !onCancel && <p className={alertOk}>{state.ok}</p>}

      {onCancel ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
          <SubmitButton pendingText="Saving…" className={btnMango}>
            Save changes
          </SubmitButton>
        </div>
      ) : (
        <SubmitButton pendingText="Saving…" className={btnMango}>
          Save template
        </SubmitButton>
      )}
    </form>
  )
}
