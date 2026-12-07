import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { ListSearch } from '@/components/ui/list-search'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { deleteAnnouncement, setAnnouncementArchived } from '../../actions'
import { formatDate } from '@/lib/format'
import { sanitizeSearch } from '@/lib/search'
import { btnDanger, btnSecondary, card, focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Announcement Archive · WorkSprout',
}

export default async function AnnouncementArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q: rawQ } = await searchParams
  const q = sanitizeSearch(rawQ)

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  let query = supabase
    .from('announcements')
    .select('id, title, body, client_ids, created_at, ends_at, archived_at')
    .order('created_at', { ascending: false })
    .limit(100)
  if (q) query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`)

  const { data } = await query

  const announcements = data ?? []

  // Same rule as the live page and the portal RPC: archived = manually
  // archived or past its end time.
  const now = new Date().getTime()
  const archived = announcements.filter(
    (a) => a.archived_at || (a.ends_at && new Date(a.ends_at).getTime() <= now),
  )

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Clients"
        title="Announcement Archive"
        description="Ended and archived announcements — hidden from client portals."
      >
        <Link
          href="/clients/announcements"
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
          Announcements
        </Link>
      </PageHeader>

      {announcements.length > 0 && (
        <div className="mb-4">
          <ListSearch
            action="/clients/announcements/archive"
            q={q}
            placeholder="Search title or message"
          />
        </div>
      )}

      {archived.length === 0 ? (
        q ? (
          <div className={`${card} p-6 text-center text-sm text-ink-3`}>
            No archived announcements match “{q}”.{' '}
            <Link href="/clients/announcements/archive" className={`font-medium text-sprout-deep hover:underline ${focus}`}>
              Clear search
            </Link>
          </div>
        ) : (
          <div className={`${card} p-6 text-center text-sm text-ink-3`}>
            Nothing archived yet. Announcements land here when they end or you archive them.
          </div>
        )
      ) : (
        <ul className="space-y-3">
          {archived.map((a) => (
            <li key={a.id} className={`${card} p-5 opacity-80`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-ink-2">{a.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <span>{formatDate(a.created_at)}</span>
                    <span
                      className={`rounded-chip px-2 py-0.5 font-medium ${
                        a.archived_at ? 'bg-mango-wash text-mango-deep' : 'bg-canvas text-ink-2'
                      }`}
                    >
                      {a.archived_at
                        ? `Archived ${formatDate(a.archived_at)}`
                        : `Ended ${a.ends_at ? formatDate(a.ends_at) : ''}`}
                    </span>
                    <span className="rounded-chip bg-canvas px-2 py-0.5 font-medium text-ink-2">
                      {a.client_ids.length} recipient{a.client_ids.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {a.archived_at && (
                    <ConfirmAction
                      action={setAnnouncementArchived}
                      id={a.id}
                      extra={{ archived: '0' }}
                      message="Restore this announcement? It will show in client portals again — unless its end time has already passed."
                      confirmLabel="Restore"
                      tone="confirm"
                      className={`${btnSecondary} px-2.5! py-1! text-xs`}
                    >
                      Restore
                    </ConfirmAction>
                  )}
                  <ConfirmAction
                    action={deleteAnnouncement}
                    id={a.id}
                    message="Delete this announcement? It's removed from the archive for good — this can't be undone."
                    className={`${btnDanger} px-2.5! py-1! text-xs`}
                  >
                    Delete
                  </ConfirmAction>
                </div>
              </div>
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-2">{a.body}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
