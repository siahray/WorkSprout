import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { formatDate, money } from '@/lib/format'
import { normalizeCurrency } from '@/lib/currency'
import { btnPrimary, btnSecondary, btnDanger, card, focus, tableHead, th, rowHover } from '@/lib/ui'
import { deleteClient, archiveClient, restoreClient, restoreDeletedClient } from '../actions'
import { ClientPortalCard } from './portal-card'

export const metadata: Metadata = {
  title: 'Client · WorkSprout',
}

function InfoRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:gap-4">
      <dt className="w-32 shrink-0 text-sm text-ink-3">{label}</dt>
      <dd className="text-sm font-medium whitespace-pre-line">{value || '—'}</dd>
    </div>
  )
}

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const { data: client } = await supabase.from('clients').select('*').eq('id', id).maybeSingle()
  if (!client) notFound()
  const isDeleted = Boolean(client.deleted_at)

  const [projectsRes, invoicesRes, quotationsRes] = await Promise.all([
    supabase
      .from('projects')
      .select('id, name, status, hourly_rate, fixed_rate')
      .eq('client_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase
      .from('invoice_balances')
      .select('id, number, status, total, balance, currency, issue_date')
      .eq('client_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('quotations')
      .select('id, number, status, total, currency, issue_date, valid_until')
      .eq('client_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const projects = projectsRes.data ?? []
  const invoices = invoicesRes.data ?? []
  const quotations = quotationsRes.data ?? []
  const projectIds = projects.map((p) => p.id)
  const { data: openRevisions } = projectIds.length
    ? await supabase.from('project_revisions').select('project_id').in('project_id', projectIds).eq('status', 'open')
    : { data: [] as { project_id: string }[] }
  const openRevisionProjects = new Set((openRevisions ?? []).map((r) => r.project_id))
  const clientCurrency = normalizeCurrency(client.currency)

  return (
    <>
      <PageHeader back={<BackLink href={isDeleted ? '/clients?archived=deleted' : '/clients'} label="Clients" />} title={client.name} description={client.company ?? undefined}>
        {client.archived_at && <StatusBadge status="archived" />}
        {isDeleted && <span className="inline-flex items-center rounded-full bg-danger-wash px-2.5 py-1 text-[11px] font-semibold text-danger">Recently deleted</span>}
        {!isDeleted && (
          <Link href={`/clients/${id}/edit`} className={`${btnSecondary} ${focus}`}>
            Edit
          </Link>
        )}
        {!isDeleted && !client.archived_at && (
          <Link href={`/projects/new?client_id=${id}`} className={`${btnPrimary} ${focus}`}>
            New Project
          </Link>
        )}
      </PageHeader>

      {isDeleted && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/25 bg-danger-wash px-5 py-4">
          <p className="text-sm text-ink-2">This client is in Recently Deleted and will be removed for good after 30 days.</p>
          <ConfirmAction
            action={restoreDeletedClient}
            id={id}
            tone="confirm"
            title="Restore client?"
            confirmLabel="Restore"
            message={`Restore ${client.name}? They'll be back in your active clients.`}
            className={`${btnSecondary} px-3! py-1.5! text-xs text-sprout-deep`}
          >
            Restore client
          </ConfirmAction>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 text-lg font-bold tracking-tight">Projects</h2>
            {projects.length === 0 ? (
              <div className={`${card} p-6 text-sm text-ink-2`}>
                No projects yet.
                {!client.archived_at && (
                  <>
                    {' '}
                    <Link href={`/projects/new?client_id=${id}`} className={`font-semibold text-sprout-deep hover:underline ${focus}`}>
                      Create One
                    </Link>
                    .
                  </>
                )}
              </div>
            ) : (
              <div className={`${card} divide-y divide-line`}>
                {projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className={`flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-canvas/60 ${focus}`}
                  >
                    <span className="font-medium">{p.name}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-ink-3 tabular-nums">
                        {[
                          p.hourly_rate != null ? `${money(p.hourly_rate, clientCurrency)}/hr` : null,
                          p.fixed_rate != null ? `${money(p.fixed_rate, clientCurrency)} fixed` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No rate'}
                      </span>
                      {openRevisionProjects.has(p.id) && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-mango-wash px-2.5 py-1 text-[11px] font-semibold text-mango-deep">
                          <span className="h-1.5 w-1.5 rounded-full bg-mango" aria-hidden="true" />
                          Revision Active
                        </span>
                      )}
                      <StatusBadge status={p.status ?? 'active'} />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold tracking-tight">Quotations</h2>
              {!client.archived_at && (
                <Link href={`/quotations/new?client_id=${id}`} className={`text-sm font-semibold text-sprout-deep hover:underline ${focus}`}>
                  New quotation
                </Link>
              )}
            </div>
            {quotations.length === 0 ? (
              <div className={`${card} p-6 text-sm text-ink-2`}>No quotations for this client yet.</div>
            ) : (
              <div className={`${card} divide-y divide-line`}>
                {quotations.map((q) => (
                  <Link
                    key={q.id}
                    href={`/quotations/${q.id}`}
                    className={`flex items-center justify-between gap-4 px-5 py-3 hover:bg-canvas/60 ${focus}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{q.number}</span>
                      <span className="block text-xs text-ink-3">
                        {formatDate(q.issue_date)}
                        {q.valid_until ? ` · valid until ${formatDate(q.valid_until)}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-sm font-medium tabular-nums">{money(q.total, normalizeCurrency(q.currency))}</span>
                      <StatusBadge status={q.status} />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-bold tracking-tight">Invoices</h2>
            {invoices.length === 0 ? (
              <div className={`${card} p-6 text-sm text-ink-2`}>No invoices for this client yet.</div>
            ) : (
              <div className={`${card} overflow-hidden`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className={tableHead}>
                      <tr>
                        <th className={th}>Invoice</th>
                        <th className={th}>Issued</th>
                        <th className={th}>Status</th>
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
                          <td className="px-5 py-3.5 text-ink-2">{formatDate(inv.issue_date)}</td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="px-5 py-3.5 text-right tabular-nums">{money(inv.balance, inv.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Details</h2>
            <dl className="mt-2 divide-y divide-line">
              <InfoRow label="Email" value={client.email} />
              <InfoRow label="Currency" value={client.currency} />
              <InfoRow label="Tax ID" value={client.tax_id} />
              <InfoRow label="Address" value={client.address} />
              <InfoRow label="Notes" value={client.notes} />
              <InfoRow label="Added" value={formatDate(client.created_at)} />
            </dl>
          </section>

          {!client.archived_at && (
            <ClientPortalCard id={id} portalCode={client.portal_code} portalEnabled={client.portal_enabled} />
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">
              {client.archived_at ? 'Archived' : 'Archive'}
            </h2>
            <p className="mt-2 text-sm text-ink-2">
              {client.archived_at
                ? `Out of your lists and pickers since ${formatDate(client.archived_at)}. Their projects, invoices, and time are untouched.`
                : 'Hide this client from lists and pickers without deleting anything. Their projects, invoices, and time stay exactly as they are.'}
            </p>
            <div className="mt-3">
              {client.archived_at ? (
                <ConfirmAction
                  action={restoreClient}
                  id={id}
                  tone="confirm"
                  message="Restore this client to your lists and pickers?"
                  className={btnSecondary}
                  errorClassName="mt-2 text-xs font-medium text-danger"
                >
                  Restore Client
                </ConfirmAction>
              ) : (
                <ConfirmAction
                  action={archiveClient}
                  id={id}
                  message="Archive this client? They'll disappear from lists and pickers — nothing is deleted."
                  className={btnSecondary}
                  errorClassName="mt-2 text-xs font-medium text-danger"
                >
                  Archive Client
                </ConfirmAction>
              )}
            </div>
          </section>

          {!isDeleted && (
            <section className={`${card} p-5`}>
              <h2 className="text-sm font-semibold text-ink-2">Danger zone</h2>
              <p className="mt-2 text-sm text-ink-2">
                Deleting moves this client to Recently Deleted for 30 days.
              </p>
              <div className="mt-3">
                <ConfirmAction
                  action={deleteClient}
                  id={id}
                  message="Move this client and their projects to Recently Deleted? You can restore them for 30 days. (Invoices stay put and block final removal.)"
                  className={btnDanger}
                  errorClassName="mt-2 text-xs font-medium text-danger"
                >
                  Delete Client
                </ConfirmAction>
              </div>
            </section>
          )}
        </aside>
      </div>
    </>
  )
}
