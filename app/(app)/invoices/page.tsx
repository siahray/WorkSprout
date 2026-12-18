import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { CountUpValue } from '@/components/ui/count-up'
import { StatusBadge } from '@/components/ui/status-badge'
import { EmptyState } from '@/components/ui/empty-state'
import { ListSearch } from '@/components/ui/list-search'
import { Pagination } from '@/components/ui/pagination'
import { clampedPage, pageCount, pageRange, parsePage, listHref } from '@/lib/pagination'
import { sanitizeSearch } from '@/lib/search'
import { formatDate, manilaToday, money } from '@/lib/format'
import { convertAmount, homeCurrency } from '@/lib/fx'
import { btnPrimary, btnSecondary, card, focus, menuItem, tableHead, th, rowHover } from '@/lib/ui'
import { display } from '@/lib/fonts'

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent: string }) {
  return (
    <div className={`${card} relative overflow-hidden p-5`}>
      <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} aria-hidden="true" />
      <p className="text-meta font-medium text-ink-3">{label}</p>
      <p className={`${display.className} mt-2 text-2xl font-extrabold leading-none tabular-nums`}>
        <CountUpValue value={value} />
      </p>
      {hint && <p className="mt-2 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

export const metadata: Metadata = {
  title: 'Invoices · WorkSprout',
}

type InvoiceRow = {
  id: string
  number: string
  status: string
  client_id: string | null
  client_name: string | null
  issue_date: string
  due_date: string | null
  total: number | string
  balance: number | string
  currency: string | null
}

const STATUS_FILTERS = [
  { key: 'all', label: 'All', activeClass: 'border-ink bg-ink text-white' },
  { key: 'overdue', label: 'Overdue', activeClass: 'border-danger/35 bg-danger-wash text-danger' },
  { key: 'draft', label: 'Draft', activeClass: 'border-ink bg-ink text-white' },
  { key: 'sent', label: 'Waiting for payment', activeClass: 'border-mango/50 bg-mango-wash text-mango-deep' },
  { key: 'partial', label: 'Partial', activeClass: 'border-mango/50 bg-mango-wash text-mango-deep' },
  { key: 'paid', label: 'Paid', activeClass: 'border-sprout/40 bg-sprout-wash text-sprout-deep' },
  { key: 'void', label: 'Void', activeClass: 'border-ink bg-ink text-white' },
] as const

type StatusFilterKey = (typeof STATUS_FILTERS)[number]['key']

function parseStatusFilter(raw: string | undefined): StatusFilterKey | undefined {
  if (!raw) return undefined
  const match = STATUS_FILTERS.find((item) => item.key === raw && item.key !== 'all')
  return match?.key
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>
}) {
  const { q: rawQ, status: rawStatus, page: rawPage } = await searchParams
  const q = sanitizeSearch(rawQ)
  const statusFilter = parseStatusFilter(rawStatus)
  const page = parsePage(rawPage)
  const { from, to } = pageRange(page)
  const today = manilaToday()

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  let query = supabase
    .from('invoice_balances')
    .select('id, number, status, client_id, client_name, issue_date, due_date, total, balance, currency', { count: 'exact' })

  if (q) {
    query = query.or(`number.ilike.%${q}%,client_name.ilike.%${q}%`)
  }
  if (statusFilter === 'overdue') {
    query = query.in('status', ['sent', 'partial']).lt('due_date', today).gt('balance', 0)
  } else if (statusFilter) {
    query = query.eq('status', statusFilter)
  }

  const [{ data, count }, { data: outstandingData }, { data: statusRows }] = await Promise.all([
    query.order('created_at', { ascending: false }).range(from, to),
    // Summed in the database: with pagination the page only ever sees one
    // slice of rows, and the header must keep reporting the real total owed.
    supabase.rpc('invoice_outstanding_by_currency'),
    supabase.from('invoice_balances').select('status, due_date, balance'),
  ])

  const allStatusRows = (statusRows ?? []) as { status: string; due_date: string | null; balance: number | string }[]
  const draftCount = allStatusRows.filter((r) => r.status === 'draft').length
  const paidCount = allStatusRows.filter((r) => r.status === 'paid').length
  const overdueCount = allStatusRows.filter(
    (r) => (r.status === 'sent' || r.status === 'partial') && r.due_date != null && r.due_date < today && Number(r.balance) > 0,
  ).length

  const invoices = (data ?? []) as InvoiceRow[]
  const total = count ?? 0
  const pages = pageCount(total)
  // ?page=999 on a 3-page list lands on page 3 instead of an empty table.
  if (total > 0 && page > pages) {
    redirect(listHref('/invoices', { q, status: statusFilter }, clampedPage(page, pages)))
  }

  // One query for the visible page, not one per row: the list has to show
  // "2 to review" without opening each invoice.
  const pendingByInvoice = new Map<string, number>()
  if (invoices.length > 0) {
    const { data: pending } = await supabase
      .from('payment_claims')
      .select('invoice_id')
      .in('invoice_id', invoices.map((inv) => inv.id))
      .eq('status', 'pending')
    for (const row of (pending ?? []) as { invoice_id: string }[]) {
      pendingByInvoice.set(row.invoice_id, (pendingByInvoice.get(row.invoice_id) ?? 0) + 1)
    }
  }

  // Outstanding is summed per currency, then converted to the home currency so
  // the headline stays a single honest number. When a rate is unavailable the
  // bucket keeps its own label rather than silently distorting the total.
  const home = await homeCurrency(supabase, claimsData.claims.sub)
  const outstandingBuckets = (outstandingData ?? {}) as Record<string, unknown>
  const buckets = Object.entries(outstandingBuckets)
    .map(([currency, raw]) => ({ currency, amount: Number(raw) || 0 }))
    .filter((b) => b.amount !== 0)
  const hasOutstanding = buckets.length > 0

  // Convert each bucket to the home currency; if any rate is unavailable the
  // whole headline falls back to per-currency labels — never a wrong total.
  let outstandingHome = 0
  let allConverted = true
  for (const bucket of buckets) {
    const converted = await convertAmount(supabase, bucket.amount, bucket.currency, home)
    if (converted === null) {
      allConverted = false
      break
    }
    outstandingHome += converted
  }
  const outstandingLabel = allConverted
    ? money(Math.round(outstandingHome * 100) / 100, home)
    : buckets.map((b) => money(b.amount, b.currency)).join(' + ')
  // Search and status filters stay visible when any filter is active so the
  // user can always clear or switch back when a slice has zero matches.
  const hasFilters = q !== '' || Boolean(statusFilter)
  const showControls = total > 0 || hasFilters

  return (
    <>
      <PageHeader
        title="Invoices"
        description={hasOutstanding ? `${outstandingLabel} outstanding across your clients.` : 'Bill tracked time and fixed fees.'}
        more={
          <>
            {total > 0 && (
              <Link
                href={listHref('/invoices/export', { q, status: statusFilter }, 1)}
                className={menuItem}
              >
                Export CSV
              </Link>
            )}
            <Link href="/invoices/payment-methods" className={menuItem}>
              Payment Methods
            </Link>
            <Link href="/invoices/recurring" className={menuItem}>
              Recurring
            </Link>
            <Link href="/invoices/rates" className={menuItem}>
              Rates
            </Link>
          </>
        }
      >
        <Link href="/invoices/new" className={`${btnPrimary} ${focus}`}>
          New Invoice
        </Link>
      </PageHeader>

      {allStatusRows.length > 0 && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Outstanding"
            value={hasOutstanding ? outstandingLabel : money(0, home)}
            hint="Sent and partly paid"
            accent="bg-mango"
          />
          <Stat
            label="Overdue"
            value={String(overdueCount)}
            hint={overdueCount === 1 ? 'Needs follow-up' : 'Past due date'}
            accent="bg-danger"
          />
          <Stat
            label="Paid"
            value={String(paidCount)}
            hint="Settled in full"
            accent="bg-sprout"
          />
          <Stat
            label="Drafts"
            value={String(draftCount)}
            hint="Waiting to send"
            accent="bg-ink/20"
          />
        </div>
      )}

      {showControls && (
        <div className="space-y-3">
          <ListSearch
            action="/invoices"
            q={q}
            placeholder="Invoice number or client"
            extraParams={{ status: statusFilter }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {STATUS_FILTERS.map((item) => {
              const active = item.key === 'all' ? !statusFilter : statusFilter === item.key
              const href = listHref(
                '/invoices',
                { q, status: item.key === 'all' ? undefined : item.key },
                1,
              )
              return (
                <Link
                  key={item.key}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${focus} ${active
                      ? item.activeClass
                      : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:bg-canvas hover:text-ink'
                    }`}
                >
                  {item.label}
                </Link>
              )
            })}
          </div>
        </div>
      )}

      <div className={showControls ? 'mt-4' : undefined}>
        {total === 0 ? (
          hasFilters ? (
            <EmptyState
              title="No invoices match"
              description={
                q
                  ? `Nothing here matches “${q}”${statusFilter ? ` in ${statusFilter}` : ''}. Try a different search or filter.`
                  : `No ${statusFilter} invoices yet.`
              }
            >
              <Link href="/invoices" className={`mt-6 ${btnSecondary} ${focus}`}>
                Reset filters
              </Link>
            </EmptyState>
          ) : (
            <EmptyState
              title="No invoices yet"
              description="Track some billable time, then turn it into an invoice in a couple of clicks."
              actionHref="/invoices/new"
              actionLabel="Create an invoice"
            />
          )
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Invoice</th>
                    <th className={th}>Client</th>
                    <th className={th}>Issued</th>
                    <th className={th}>Due</th>
                    <th className={th}>Status</th>
                    <th className={`${th} text-right`}>Total</th>
                    <th className={`${th} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className={rowHover}>
                      <td className="px-5 py-3.5 font-semibold">
                        <Link href={`/invoices/${inv.id}`} className={`text-sprout-deep hover:underline ${focus}`}>
                          {inv.number}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 text-ink-2">
                        {inv.client_id ? (
                          <Link href={`/clients/${inv.client_id}`} className="underline-offset-2 hover:text-sprout-deep hover:underline">
                            {inv.client_name ?? '—'}
                          </Link>
                        ) : (
                          (inv.client_name ?? '—')
                        )}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap text-ink-3">{formatDate(inv.issue_date)}</td>
                      <td
                        className={`px-5 py-3.5 whitespace-nowrap ${inv.due_date &&
                            inv.due_date < today &&
                            (inv.status === 'sent' || inv.status === 'partial') &&
                            Number(inv.balance) > 0
                            ? 'font-medium text-danger'
                            : 'text-ink-3'
                          }`}
                      >
                        {inv.due_date ? formatDate(inv.due_date) : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={inv.status} />
                          {pendingByInvoice.get(inv.id) ? (
                            <span className="rounded-chip bg-mango-wash px-2 py-0.5 text-meta font-semibold text-mango-deep">
                              {pendingByInvoice.get(inv.id)} to review
                            </span>
                          ) : null}
                        </div>
                      </td>
                      {/* Total is the ask, balance is the answer. The column that
                          still needs chasing is the dark one; a settled ₱0 fades
                          out of the way. */}
                      <td className="px-5 py-3.5 text-right tabular-nums text-ink-2">{money(inv.total, inv.currency ?? 'PHP')}</td>
                      <td
                        className={`px-5 py-3.5 text-right font-semibold tabular-nums ${Number(inv.balance) > 0 ? 'text-ink' : 'text-ink-4'
                          }`}
                      >
                        {money(inv.balance, inv.currency ?? 'PHP')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pages={pages} basePath="/invoices" params={{ q, status: statusFilter }} />
          </div>
        )}
      </div>
    </>
  )
}
