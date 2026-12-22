import { createClient } from '@/lib/supabase/server'
import type { DateRange } from '@/lib/period'
import { fxRate, homeCurrency } from '@/lib/fx'
import { normalizeCurrency } from '@/lib/currency'

type Supabase = Awaited<ReturnType<typeof createClient>>

export type ReportInvoiceRow = {
  client_id: string | null
  issue_date: string
  status: string
  subtotal: number | string
  tax_amount: number | string
  total: number | string
  taxes: unknown
}

export type ReportPaymentRow = { paid_at: string; amount: number | string }
export type ReportExpenseRow = {
  spent_on: string
  amount: number | string
  project_id: string | null
}
export type ReportProjectRow = { id: string; client_id: string | null }
export type ReportClientRow = { id: string; name: string }

export type ReportData = {
  /** Workspace home currency every amount below has been converted into. */
  home: string
  invoices: ReportInvoiceRow[]
  payments: ReportPaymentRow[]
  expenses: ReportExpenseRow[]
  projects: ReportProjectRow[]
  clients: ReportClientRow[]
}

/**
 * One fetch for everything /reports renders and exports, so the page and the
 * CSV route can never disagree about the same period. Income-side invoices
 * arrive already excluding drafts and voids (the P&L definition); clients
 * include archived ones so every historical invoice still maps to a name and
 * the per-client breakdown always foots to the totals.
 *
 * Money is normalised to the workspace home currency here — the report
 * builders stay currency-agnostic and every figure on screen and in the CSV
 * is in `home`. A currency with no available FX rate fails the whole load
 * rather than silently reporting a wrong total.
 *
 * Returns null on any query error — a report of zeroes produced by a failed
 * query would be a lie about money, so callers show the failure instead.
 */
export async function loadReportData(supabase: Supabase, range: DateRange): Promise<ReportData | null> {
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return null
  const home = await homeCurrency(supabase, userId)

  const [invoicesRes, paymentsRes, expensesRes, projectsRes, clientsRes] = await Promise.all([
    supabase
      .from('invoice_balances')
      .select('client_id, issue_date, status, subtotal, tax_amount, total, taxes, currency')
      .gte('issue_date', range.from)
      .lte('issue_date', range.to)
      .not('status', 'in', '(draft,void)')
      .order('issue_date', { ascending: true }),
    supabase
      .from('payments')
      .select('paid_at, amount, invoice:invoices(currency)')
      .gte('paid_at', range.from)
      .lte('paid_at', range.to)
      .order('paid_at', { ascending: true }),
    supabase
      .from('expenses')
      .select('spent_on, amount, project_id, currency')
      .gte('spent_on', range.from)
      .lte('spent_on', range.to)
      .order('spent_on', { ascending: true }),
    supabase.from('projects').select('id, client_id').is('deleted_at', null),
    supabase.from('clients').select('id, name').is('deleted_at', null).order('name', { ascending: true }),
  ])

  if (
    invoicesRes.error ||
    paymentsRes.error ||
    expensesRes.error ||
    projectsRes.error ||
    clientsRes.error
  ) {
    return null
  }

  // One rate lookup per distinct currency — fxRate itself caches daily, and
  // same-currency pairs short-circuit without touching the network.
  const rateCache = new Map<string, number | null>()
  const rateToHome = async (currency: string | null | undefined): Promise<number | null> => {
    const code = normalizeCurrency(currency)
    if (code === home) return 1
    if (!rateCache.has(code)) rateCache.set(code, await fxRate(supabase, code, home))
    return rateCache.get(code) ?? null
  }
  const toHome = async (value: number | string, currency: string | null | undefined): Promise<number | null> => {
    const rate = await rateToHome(currency)
    if (rate === null) return null
    return Math.round(Number(value) * rate * 100) / 100
  }

  const invoiceRows = (invoicesRes.data ?? []) as unknown as (ReportInvoiceRow & { currency: string | null })[]
  const paymentRows = (paymentsRes.data ?? []) as unknown as {
    paid_at: string
    amount: number | string
    invoice: { currency: string | null } | null
  }[]
  const expenseRows = (expensesRes.data ?? []) as unknown as (ReportExpenseRow & { currency: string | null })[]

  const [invoices, payments, expenses] = await Promise.all([
    Promise.all(
      invoiceRows.map(async (row) => {
        const [subtotal, tax_amount, total] = await Promise.all([
          toHome(row.subtotal, row.currency),
          toHome(row.tax_amount, row.currency),
          toHome(row.total, row.currency),
        ])
        if (subtotal === null || tax_amount === null || total === null) return null
        const { currency: _currency, ...rest } = row
        return { ...rest, subtotal, tax_amount, total }
      }),
    ),
    Promise.all(
      paymentRows.map(async (row) => {
        const amount = await toHome(row.amount, row.invoice?.currency)
        if (amount === null) return null
        return { paid_at: row.paid_at, amount }
      }),
    ),
    Promise.all(
      expenseRows.map(async (row) => {
        const amount = await toHome(row.amount, row.currency)
        if (amount === null) return null
        const { currency: _currency, ...rest } = row
        return { ...rest, amount }
      }),
    ),
  ])

  if (invoices.includes(null) || payments.includes(null) || expenses.includes(null)) {
    return null
  }

  return {
    home,
    invoices: invoices as ReportInvoiceRow[],
    payments: payments as ReportPaymentRow[],
    expenses: expenses as ReportExpenseRow[],
    projects: (projectsRes.data ?? []) as ReportProjectRow[],
    clients: (clientsRes.data ?? []) as ReportClientRow[],
  }
}
