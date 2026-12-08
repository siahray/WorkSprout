// Pure parsing/typing for recurring_invoices.lines — kept separate from
// lib/automations/recurring.ts so client-safe callers (server actions, tests)
// don't pull in the job's server-only dependencies.

import type { DraftInvoiceLine } from '@/lib/invoice-draft'
import { isUuid } from '@/lib/validation'

// A template line is either a manual line ({description, quantity, unit_rate})
// or a rate-card reference ({rate_id, rate_currency} plus a unit_rate/
// description snapshot kept as the fallback if the rate is ever deleted).
// Rate lines always carry quantity; the price is resolved fresh at draft time
// so rate-card edits propagate to every future invoice.
export type RecurringLine = DraftInvoiceLine & {
  rate_id?: string
  rate_currency?: string | null
}

export function parseRecurringLines(raw: unknown): RecurringLine[] | null {
  if (!Array.isArray(raw)) return null
  const items: RecurringLine[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return null
    const line = entry as {
      description?: unknown
      quantity?: unknown
      unit_rate?: unknown
      rate_id?: unknown
      rate_currency?: unknown
    }
    const description = typeof line.description === 'string' ? line.description.trim() : ''
    const quantity = Number(line.quantity)
    const unitRate = Number(line.unit_rate)
    if (!description || !Number.isFinite(quantity) || quantity <= 0) return null
    if (!Number.isFinite(unitRate) || unitRate < 0) return null
    const item: RecurringLine = {
      description: description.slice(0, 200),
      quantity,
      unit_rate: unitRate,
    }
    if (line.rate_id !== undefined && line.rate_id !== null && line.rate_id !== '') {
      if (typeof line.rate_id !== 'string' || !isUuid(line.rate_id)) return null
      item.rate_id = line.rate_id
      item.rate_currency =
        typeof line.rate_currency === 'string' && line.rate_currency.trim()
          ? line.rate_currency.trim().toUpperCase()
          : null
    }
    items.push(item)
  }
  return items.length ? items : null
}
