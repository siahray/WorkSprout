import 'server-only'

// Re-denominate every money record still in `from` to `to` at today's FX
// rate. Runs when the workspace home currency changes: clients, projects,
// the rate card, invoices (+items, payments, claims), quotations, expenses
// and recurring templates all follow. Records already in another currency
// are untouched — a USD client stays USD.
//
// Idempotent by construction: each step only touches rows still carrying
// `from`, so a mid-run failure can be retried by saving settings again (the
// daily FX cache keeps the rate stable within a Manila day). Not
// transactional — on failure the caller aborts before touching the profile,
// leaving a valid mixed-currency state that the retry completes.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/export'
import { fxRate } from '@/lib/fx'
import { normalizeCurrency, type Currency } from '@/lib/currency'
import { round2 } from '@/lib/tax'
import { parseRecurringLines } from '@/lib/recurring-lines'
import { logError } from '@/lib/log'

type Result = { ok: true; changed: number } | { ok: false; error: string }

const chunk = <T>(rows: T[], size = 200): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

export async function redenominateCurrency(
  supabase: SupabaseClient,
  userId: string,
  from: Currency,
  to: Currency,
): Promise<Result> {
  if (from === to) return { ok: true, changed: 0 }

  const rate = await fxRate(supabase, from, to)
  if (rate === null) {
    return { ok: false, error: `No exchange rate is available for ${from} → ${to} right now.` }
  }
  const convert = (value: number) => round2(value * rate)
  let changed = 0

  const fail = (step: string, message: string): Result => {
    logError('currency redenomination failed', { step, message })
    return { ok: false, error: `Currency conversion stopped at ${step} — save again to retry.` }
  }

  // --- Client currency map (needed before clients are updated: project
  // rates and manual recurring lines are denominated in it).
  const clientRows = await fetchAll<{ id: string; currency: string | null }>((f, t) =>
    supabase.from('clients').select('id, currency').eq('user_id', userId).range(f, t),
  )
  if (clientRows === null) return fail('clients', 'could not load clients')
  const clientCurrency = new Map(clientRows.map((c) => [c.id, normalizeCurrency(c.currency)]))
  const convertedClientIds = clientRows
    .filter((c) => normalizeCurrency(c.currency) === from)
    .map((c) => c.id)

  // --- Projects: hourly/fixed rates follow the client's currency.
  if (convertedClientIds.length > 0) {
    const projects = await fetchAll<{ id: string; hourly_rate: number | string | null; fixed_rate: number | string | null }>(
      (f, t) =>
        supabase
          .from('projects')
          .select('id, hourly_rate, fixed_rate')
          .eq('user_id', userId)
          .in('client_id', convertedClientIds)
          .range(f, t),
    )
    if (projects === null) return fail('projects', 'could not load projects')
    for (const project of projects) {
      const hourly = project.hourly_rate == null ? null : convert(Number(project.hourly_rate))
      const fixed = project.fixed_rate == null ? null : convert(Number(project.fixed_rate))
      if (hourly === Number(project.hourly_rate) && fixed === Number(project.fixed_rate)) continue
      const { error } = await supabase
        .from('projects')
        .update({ hourly_rate: hourly, fixed_rate: fixed })
        .eq('id', project.id)
      if (error) return fail('projects', error.message)
      changed++
    }
  }

  // --- Recurring templates: manual lines are in the client's currency;
  // rate-card lines keep a unit_rate/rate_currency fallback in the rate's
  // currency (null reads as PHP, matching the draft-time conversion).
  const templates = await fetchAll<{ id: string; client_id: string; lines: unknown }>((f, t) =>
    supabase.from('recurring_invoices').select('id, client_id, lines').eq('user_id', userId).range(f, t),
  )
  if (templates === null) return fail('recurring invoices', 'could not load templates')
  for (const template of templates) {
    const lines = parseRecurringLines(template.lines)
    if (!lines) continue
    const templateClientCurrency = clientCurrency.get(template.client_id) ?? 'PHP'
    let touched = false
    const next = lines.map((line) => {
      if (line.rate_id) {
        const effective = normalizeCurrency(line.rate_currency)
        if (effective !== from) return line
        touched = true
        return { ...line, unit_rate: convert(line.unit_rate), rate_currency: to }
      }
      if (templateClientCurrency !== from) return line
      touched = true
      return { ...line, unit_rate: convert(line.unit_rate) }
    })
    if (!touched) continue
    const { error } = await supabase
      .from('recurring_invoices')
      .update({ lines: next })
      .eq('id', template.id)
    if (error) return fail('recurring invoices', error.message)
    changed++
  }

  // --- Clients: flip the billing currency itself.
  for (const ids of chunk(convertedClientIds)) {
    const { error } = await supabase.from('clients').update({ currency: to }).in('id', ids)
    if (error) return fail('clients', error.message)
    changed += ids.length
  }

  // --- Rate card.
  const rates = await fetchAll<{ id: string; unit_rate: number | string; extra_revision_rate: number | string | null }>(
    (f, t) =>
      supabase
        .from('service_rates')
        .select('id, unit_rate, extra_revision_rate')
        .eq('user_id', userId)
        .eq('currency', from)
        .range(f, t),
  )
  if (rates === null) return fail('rate card', 'could not load rates')
  for (const rateRow of rates) {
    const { error } = await supabase
      .from('service_rates')
      .update({
        unit_rate: convert(Number(rateRow.unit_rate)),
        extra_revision_rate:
          rateRow.extra_revision_rate == null ? null : convert(Number(rateRow.extra_revision_rate)),
        currency: to,
      })
      .eq('id', rateRow.id)
    if (error) return fail('rate card', error.message)
    changed++
  }

  // --- Invoices, then everything denominated in them.
  const invoices = await fetchAll<{ id: string; subtotal: number | string; tax_amount: number | string; total: number | string }>(
    (f, t) =>
      supabase
        .from('invoices')
        .select('id, subtotal, tax_amount, total')
        .eq('user_id', userId)
        .eq('currency', from)
        .range(f, t),
  )
  if (invoices === null) return fail('invoices', 'could not load invoices')
  const invoiceIds = invoices.map((i) => i.id)
  for (const invoice of invoices) {
    const { error } = await supabase
      .from('invoices')
      .update({
        currency: to,
        subtotal: convert(Number(invoice.subtotal)),
        tax_amount: convert(Number(invoice.tax_amount)),
        total: convert(Number(invoice.total)),
      })
      .eq('id', invoice.id)
    if (error) return fail('invoices', error.message)
    changed++
  }

  for (const ids of chunk(invoiceIds)) {
    const [items, payments, claims] = await Promise.all([
      fetchAll<{ id: string; unit_rate: number | string }>((f, t) =>
        supabase.from('invoice_items').select('id, unit_rate').in('invoice_id', ids).range(f, t),
      ),
      fetchAll<{ id: string; amount: number | string }>((f, t) =>
        supabase.from('payments').select('id, amount').in('invoice_id', ids).range(f, t),
      ),
      fetchAll<{ id: string; amount: number | string; currency: string | null }>((f, t) =>
        supabase
          .from('payment_claims')
          .select('id, amount, currency')
          .in('invoice_id', ids)
          .range(f, t),
      ),
    ])
    if (items === null || payments === null || claims === null) {
      return fail('invoice lines', 'could not load invoice children')
    }
    for (const item of items) {
      const { error } = await supabase
        .from('invoice_items')
        .update({ unit_rate: convert(Number(item.unit_rate)) })
        .eq('id', item.id)
      if (error) return fail('invoice lines', error.message)
      changed++
    }
    for (const payment of payments) {
      const { error } = await supabase
        .from('payments')
        .update({ amount: convert(Number(payment.amount)) })
        .eq('id', payment.id)
      if (error) return fail('payments', error.message)
      changed++
    }
    for (const claim of claims) {
      // A claim with an explicit currency is a paid-side record — the amount
      // is what the client actually sent, in that currency, and stays as-is.
      // Only currency-less claims were denominated in the invoice's currency.
      if (claim.currency) continue
      const { error } = await supabase
        .from('payment_claims')
        .update({ amount: convert(Number(claim.amount)) })
        .eq('id', claim.id)
      if (error) return fail('payment claims', error.message)
      changed++
    }
  }

  // --- Quotations: line items live in a jsonb array.
  const quotes = await fetchAll<{
    id: string
    items: unknown
    subtotal: number | string
    tax_amount: number | string
    total: number | string
  }>((f, t) =>
    supabase
      .from('quotations')
      .select('id, items, subtotal, tax_amount, total')
      .eq('user_id', userId)
      .eq('currency', from)
      .range(f, t),
  )
  if (quotes === null) return fail('quotations', 'could not load quotations')
  for (const quote of quotes) {
    const items = Array.isArray(quote.items)
      ? quote.items.map((entry) => {
          if (!entry || typeof entry !== 'object') return entry
          const item = entry as Record<string, unknown>
          const rate = Number(item.unit_rate)
          return Number.isFinite(rate) ? { ...item, unit_rate: convert(rate) } : item
        })
      : quote.items
    const { error } = await supabase
      .from('quotations')
      .update({
        currency: to,
        items,
        subtotal: convert(Number(quote.subtotal)),
        tax_amount: convert(Number(quote.tax_amount)),
        total: convert(Number(quote.total)),
      })
      .eq('id', quote.id)
    if (error) return fail('quotations', error.message)
    changed++
  }

  // --- Payment home equivalents follow the home currency. Paid-side fields
  // (currency, paid_amount, fx_rate) record what the client actually sent and
  // are never re-denominated.
  const homePayments = await fetchAll<{
    id: string
    amount_home: number | string | null
  }>((f, t) =>
    supabase
      .from('payments')
      .select('id, amount_home')
      .eq('user_id', userId)
      .eq('home_currency', from)
      .not('amount_home', 'is', null)
      .range(f, t),
  )
  if (homePayments === null) return fail('payments', 'could not load home equivalents')
  for (const payment of homePayments) {
    const { error } = await supabase
      .from('payments')
      .update({ amount_home: convert(Number(payment.amount_home)), home_currency: to })
      .eq('id', payment.id)
    if (error) return fail('payments', error.message)
    changed++
  }

  // --- Expenses.
  const expenses = await fetchAll<{ id: string; amount: number | string }>((f, t) =>
    supabase.from('expenses').select('id, amount').eq('user_id', userId).eq('currency', from).range(f, t),
  )
  if (expenses === null) return fail('expenses', 'could not load expenses')
  for (const expense of expenses) {
    const { error } = await supabase
      .from('expenses')
      .update({ amount: convert(Number(expense.amount)), currency: to })
      .eq('id', expense.id)
    if (error) return fail('expenses', error.message)
    changed++
  }

  return { ok: true, changed }
}
