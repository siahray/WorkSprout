import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ListSearch } from '@/components/ui/list-search'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { listHref } from '@/lib/pagination'
import { sanitizeSearch } from '@/lib/search'
import { formatDate, money } from '@/lib/format'
import { homeCurrency, moneyLabel, type MoneyPart } from '@/lib/fx'
import { btnPrimary, btnSecondary, btnGhost, card, focus, tableHead, th, rowHover } from '@/lib/ui'
import { ClientSortSelect } from './sort-select'
import { restoreDeletedClient } from './actions'

export const metadata: Metadata = {
  title: 'Clients · WorkSprout',
}

const SORTS = ['default', 'name', 'latest'] as const
type ClientSort = (typeof SORTS)[number]

function parseClientSort(value: string | undefined): ClientSort {
  return SORTS.includes(value as ClientSort) ? (value as ClientSort) : 'default'
}

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string; q?: string; sort?: string }>
}) {
  const { archived, q: rawQ, sort: rawSort } = await searchParams
  const showArchived = archived === '1'
  const showDeleted = archived === 'deleted'
  const q = sanitizeSearch(rawQ)
  const sort = parseClientSort(rawSort)

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const base = supabase
    .from('clients')
    .select('id, name, company, email, created_at, archived_at, deleted_at')
  let filtered = showDeleted
    ? base.not('deleted_at', 'is', null)
    : showArchived
      ? base.is('deleted_at', null).not('archived_at', 'is', null)
      : base.is('deleted_at', null).is('archived_at', null)
  if (q) {
    filtered = filtered.or(`name.ilike.%${q}%,company.ilike.%${q}%,email.ilike.%${q}%`)
  }
  const ordered =
    sort === 'name'
      ? filtered.order('name', { ascending: true })
      : sort === 'latest'
        ? filtered.order('created_at', { ascending: false })
        : filtered.order('created_at', { ascending: true })

  const [clientsRes, archivedCountRes, deletedCountRes, projectsRes, balancesRes] = await Promise.all([
    ordered,
    supabase
      .from('clients')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .not('archived_at', 'is', null),
    supabase
      .from('clients')
      .select('id', { count: 'exact', head: true })
      .not('deleted_at', 'is', null),
    supabase.from('projects').select('id, client_id').is('deleted_at', null),
    supabase.from('invoice_balances').select('client_id, balance, currency').in('status', ['sent', 'partial']),
  ])

  const clients = clientsRes.data ?? []
  const archivedCount = archivedCountRes.count ?? 0
  const deletedCount = deletedCountRes.count ?? 0
  const projects = projectsRes.data ?? []
  const balances = balancesRes.data ?? []
  const showControls = clients.length > 0 || q !== '' || sort !== 'default'
  const listParams = { archived: showArchived ? '1' : undefined, sort: sort !== 'default' ? sort : undefined }
  const clearHref = listHref('/clients', listParams, 1)

  const header = (
    <PageHeader
      title="Clients"
      description={
        showDeleted
          ? 'Deleted clients stay here for 30 days, then they\'re removed for good.'
          : showArchived
            ? 'Hidden from lists and pickers — open one to restore or delete it.'
            : 'The people and companies you work with.'
      }
    >
      {(showArchived || showDeleted) && (
        <Link href="/clients" className={`${btnSecondary} ${focus}`}>
          Active clients
        </Link>
      )}
      {!showArchived && archivedCount > 0 && (
        <Link href="/clients?archived=1" className={`${btnSecondary} ${focus}`}>
          Archived ({archivedCount})
        </Link>
      )}
      {!showDeleted && deletedCount > 0 && (
        <Link href="/clients?archived=deleted" className={`${btnSecondary} ${focus}`}>
          Recently deleted ({deletedCount})
        </Link>
      )}
      {!showDeleted && !showArchived && (
        <Link href="/clients/new" className={`${btnPrimary} ${focus}`}>
          Add Client
        </Link>
      )}
      <Link
        href="/clients/announcements"
        aria-label="Announcements"
        title="Announcements"
        className={`inline-flex h-10 w-10 items-center justify-center rounded-control border border-line-strong bg-panel text-ink transition-all hover:border-ink-4 hover:bg-canvas active:translate-y-px ${focus}`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m3 11 18-5v12L3 14v-3z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      </Link>
    </PageHeader>
  )

  const controls = showControls && (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <ListSearch
        action="/clients"
        q={q}
        placeholder="Name, company, or email"
        extraParams={listParams}
        className="min-w-0 flex-1"
      />
      <ClientSortSelect value={sort} archived={showArchived} q={q} />
    </div>
  )

  if (clients.length === 0) {
    return (
      <>
        {header}
        {controls}
        <div className={showControls ? 'mt-4' : undefined}>
          {q ? (
            <EmptyState
              title="No clients match"
              description={`Nothing here matches “${q}”. Try a different name, company, or email.`}
            >
              <Link href={clearHref} className={`mt-6 ${btnSecondary} ${focus}`}>
                Clear search
              </Link>
            </EmptyState>
          ) : showArchived ? (
            <EmptyState
              title="No archived clients"
              description="Clients you archive will appear here, with everything they own intact."
              actionHref="/clients"
              actionLabel="View active clients"
            />
          ) : archivedCount > 0 ? (
            <EmptyState
              title="No active clients"
              description="Every client is archived. Restore one to work with it again."
              actionHref="/clients?archived=1"
              actionLabel="View archived clients"
            />
          ) : (
            <EmptyState
              title="No clients yet"
              description="Add your first client to start grouping projects, time, and invoices."
              actionHref="/clients/new"
              actionLabel="Add a client"
            />
          )}
        </div>
      </>
    )
  }

  const projectCount = new Map<string, number>()
  for (const p of projects) {
    projectCount.set(p.client_id, (projectCount.get(p.client_id) ?? 0) + 1)
  }

  const outstandingParts = new Map<string, MoneyPart[]>()
  for (const b of balances) {
    const parts = outstandingParts.get(b.client_id) ?? []
    parts.push({ amount: Number(b.balance), currency: b.currency })
    outstandingParts.set(b.client_id, parts)
  }
  const home = await homeCurrency(supabase, claimsData.claims.sub)
  const outstanding = new Map(
    await Promise.all(
      [...outstandingParts.entries()].map(async ([id, parts]) => [
        id,
        await moneyLabel(supabase, parts, home),
      ] as const),
    ),
  )

  return (
    <>
      {header}

      {controls}

      <div className={showControls ? 'mt-4' : undefined}>
        <div className={`${card} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={tableHead}>
              <tr>
                <th className={th}>Client</th>
                <th className={th}>Email</th>
                <th className={th}>{showDeleted ? 'Deleted' : showArchived ? 'Archived' : 'Client Since'}</th>
                <th className={`${th} text-right`}>Projects</th>
                <th className={`${th} text-right`}>{showDeleted ? '' : 'Outstanding'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {clients.map((c) => (
                <tr key={c.id} className={rowHover}>
                  <td className="px-5 py-3.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <Link href={`/clients/${c.id}`} className={`font-semibold text-sprout-deep hover:underline ${focus}`}>
                        {c.name}
                      </Link>
                      {showArchived && <StatusBadge status="archived" />}
                    </span>
                    {c.company && <p className="text-xs text-ink-3">{c.company}</p>}
                  </td>
                  <td className="px-5 py-3.5 text-ink-2">{c.email ?? '—'}</td>
                  <td className="px-5 py-3.5 text-ink-2">
                    {formatDate(
                      showDeleted && c.deleted_at
                        ? c.deleted_at
                        : showArchived && c.archived_at
                          ? c.archived_at
                          : c.created_at,
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums text-ink-2">
                    {projectCount.get(c.id) ?? 0}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {showDeleted ? (
                      <ConfirmAction
                        action={restoreDeletedClient}
                        id={c.id}
                        tone="confirm"
                        title="Restore client?"
                        confirmLabel="Restore"
                        message={`Restore ${c.name}? They'll be back in your active clients.`}
                        className={`${btnGhost} px-2.5! py-1.5! text-xs text-sprout-deep`}
                      >
                        Restore
                      </ConfirmAction>
                    ) : (
                      <span className="tabular-nums font-medium">{outstanding.get(c.id) ?? money(0, home)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      </div>
    </>
  )
}
