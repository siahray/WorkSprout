import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatDate, money } from '@/lib/format'
import { normalizeCurrency } from '@/lib/currency'
import { btnPrimary, card, focus, rowHover, tableHead, th } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Quotations · WorkSprout',
}

type QuotationRow = {
  id: string
  number: string
  status: string
  issue_date: string
  valid_until: string | null
  total: number | string
  currency: string | null
  client: { name: string } | null
}

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'sent', label: 'Sent' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
  { value: 'converted', label: 'Invoiced' },
] as const

export default async function QuotationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>
}) {
  const { status: rawStatus } = await searchParams
  const statusFilter = STATUS_FILTERS.some((f) => f.value === rawStatus) ? (rawStatus ?? '') : ''

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  let query = supabase
    .from('quotations')
    .select('id, number, status, issue_date, valid_until, total, currency, client:clients(name)', {
      count: 'exact',
    })
    .order('created_at', { ascending: false })

  if (statusFilter) query = query.eq('status', statusFilter)

  const { data, count } = await query
  const quotes = (data ?? []) as unknown as QuotationRow[]

  return (
    <>
      <PageHeader title="Quotations" description="Proposals you send before the work — accept one and it becomes an invoice.">
        <Link href="/quotations/new" className={`${btnPrimary} ${focus}`}>
          New Quotation
        </Link>
      </PageHeader>

      {quotes.length === 0 ? (
        <EmptyState
          title={statusFilter ? 'Nothing in this view' : 'No quotations yet'}
          description={
            statusFilter
              ? 'Try a different filter, or create a new quotation.'
              : 'Draft a proposal for a client, share the link, and convert it to an invoice once they accept.'
          }
          actionHref="/quotations/new"
          actionLabel="New Quotation"
        />
      ) : (
        <section className={card}>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-5 py-3">
            {STATUS_FILTERS.map((f) => (
              <Link
                key={f.value}
                href={f.value ? `/quotations?status=${f.value}` : '/quotations'}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === f.value
                    ? 'bg-sprout text-white'
                    : 'bg-canvas text-ink-2 hover:bg-line/60'
                } ${focus}`}
              >
                {f.label}
              </Link>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className={th}>Number</th>
                  <th className={th}>Client</th>
                  <th className={th}>Issued</th>
                  <th className={th}>Valid until</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {quotes.map((q) => (
                  <tr key={q.id} className={rowHover}>
                    <td className="px-5 py-3.5 font-semibold">
                      <Link href={`/quotations/${q.id}`} className={`text-sprout-deep hover:underline ${focus}`}>
                        {q.number}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5 text-ink-2">{q.client?.name ?? '—'}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-ink-3">{formatDate(q.issue_date)}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-ink-3">{q.valid_until ? formatDate(q.valid_until) : '—'}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={q.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right font-medium tabular-nums">
                      {money(q.total, normalizeCurrency(q.currency))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-5 py-3 text-xs text-ink-3">
            {count ?? quotes.length} quotation{(count ?? quotes.length) === 1 ? '' : 's'}
          </p>
        </section>
      )}
    </>
  )
}
