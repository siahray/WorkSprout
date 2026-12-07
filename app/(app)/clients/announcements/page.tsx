import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { AnnouncementForm } from './announcement-form'
import { publishAnnouncement, deleteAnnouncement, setAnnouncementArchived } from '../actions'
import { formatDate, formatDateTime } from '@/lib/format'
import { btnDanger, btnSecondary, card, focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Announcements · WorkSprout',
}

export default async function AnnouncementsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const [clientsRes, announcementsRes] = await Promise.all([
    supabase
      .from('clients')
      .select('id, name, company, email')
      .is('archived_at', null)
      .order('name', { ascending: true }),
    supabase
      .from('announcements')
      .select('id, title, body, client_ids, created_at, ends_at, archived_at')
      .order('created_at', { ascending: false })
      .limit(50),
  ])

  const clients = clientsRes.data ?? []
  const announcements = announcementsRes.data ?? []

  // Live = not manually archived and not past its end time. Everything else
  // lives on the archive page — matching the portal RPC's filter exactly.
  const now = new Date().getTime()
  const isLive = (a: (typeof announcements)[number]) =>
    !a.archived_at && (!a.ends_at || new Date(a.ends_at).getTime() > now)
  const live = announcements.filter(isLive)
  const archivedCount = announcements.length - live.length

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Clients"
        title="Announcements"
        description="Broadcast updates to your clients — published announcements appear directly in their portal."
      >
        <Link
          href="/clients"
          className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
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
            className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          Clients
        </Link>
        {archivedCount > 0 && (
          <Link href="/clients/announcements/archive" className={`${btnSecondary} ${focus}`}>
            Archive ({archivedCount})
          </Link>
        )}
      </PageHeader>

      {clients.length === 0 ? (
        <EmptyState
          title="No active clients"
          description="Add a client first — announcements are delivered through their portal."
          actionHref="/clients/new"
          actionLabel="Add a client"
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
          <AnnouncementForm action={publishAnnouncement} clients={clients} />

          <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-ink">Live Announcements</h2>
                {live.length > 0 && (
                  <span className="rounded-chip bg-panel px-2 py-0.5 text-xs font-semibold text-ink-3 ring-1 ring-line">
                    {live.length}
                  </span>
                )}
              </div>

              {live.length === 0 ? (
                <div className={`${card} p-6 text-center text-sm text-ink-3`}>
                  No live announcements. Published updates appear here until they end or are archived.
                </div>
              ) : (
                <ul className="space-y-3">
                  {live.map((a) => (
                    <li key={a.id} className={`${card} p-5`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{a.title}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                            <span>{formatDate(a.created_at)}</span>
                            {a.ends_at && <span>· Ends {formatDateTime(a.ends_at)}</span>}
                            <span className="rounded-chip bg-canvas px-2 py-0.5 font-medium text-ink-2">
                              {a.client_ids.length} recipient{a.client_ids.length === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <ConfirmAction
                            action={setAnnouncementArchived}
                            id={a.id}
                            extra={{ archived: '1' }}
                            message="Archive this announcement? It will disappear from client portals."
                            confirmLabel="Archive"
                            tone="confirm"
                            className={`${btnSecondary} px-2.5! py-1! text-xs`}
                          >
                            Archive
                          </ConfirmAction>
                          <ConfirmAction
                            action={deleteAnnouncement}
                            id={a.id}
                            message="Delete this announcement? It disappears from client portals permanently — this can't be undone."
                            className={`${btnDanger} px-2.5! py-1! text-xs`}
                          >
                            Delete
                          </ConfirmAction>
                        </div>
                      </div>
                      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-2">
                        {a.body}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </div>
      )}
    </div>
  )
}
