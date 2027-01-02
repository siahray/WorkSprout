import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ForwardingCard } from './forwarding-card'
import { formatDateTime } from '@/lib/format'
import { card, focus, meta } from '@/lib/ui'
import { featureAllowed, resolvePlan } from '@/lib/plans'
import { UpgradePrompt } from '@/components/upgrade-prompt'

export const metadata: Metadata = {
  title: 'Inbox · WorkSprout',
}

type ThreadRow = {
  id: string
  subject: string
  unread: boolean
  last_message_at: string
  last_snippet: string | null
  clients: { name: string; email: string | null }[] | null
}

export default async function InboxPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')
  const userId = claimsData.claims.sub as string

  const plan = await resolvePlan(supabase, userId)
  if (!featureAllowed(plan, 'inbox')) {
    return <UpgradePrompt feature="inbox" title="Inbox" plan={plan} />
  }

  const [{ data: threadsData }, { data: profile }] = await Promise.all([
    supabase
      .from('inbox_threads')
      .select('id, subject, unread, last_message_at, last_snippet, clients(name, email)')
      .order('last_message_at', { ascending: false })
      .limit(100),
    supabase.from('profiles').select('inbox_address').eq('id', userId).maybeSingle(),
  ])

  const threads = (threadsData ?? []) as ThreadRow[]
  const inboxAddress = (profile?.inbox_address as string | null) ?? null

  return (
    <>
      <PageHeader
        title="Inbox"
        description={
          inboxAddress
            ? `Mail sent to ${inboxAddress} lands here — replies thread automatically.`
            : 'Inbound email conversations land here.'
        }
      />

      {inboxAddress && <ForwardingCard address={inboxAddress} />}

      {threads.length === 0 ? (
        <EmptyState
          title="No conversations yet"
          description={
            inboxAddress
              ? `Send or forward mail to ${inboxAddress} and it will appear here, matched to your clients automatically.`
              : 'Inbound email conversations will appear here once mail arrives at your WorkSprout address.'
          }
        />
      ) : (
        <div className={`${card} divide-y divide-line overflow-hidden`}>
          {threads.map((thread) => (
            <Link
              key={thread.id}
              href={`/inbox/${thread.id}`}
              className={`flex items-start gap-3 px-5 py-4 transition-colors hover:bg-canvas ${focus}`}
            >
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${thread.unread ? 'bg-mango' : 'bg-transparent'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span
                    className={`min-w-0 truncate text-body ${thread.unread ? 'font-semibold text-ink' : 'font-medium text-ink-2'}`}
                  >
                    {thread.subject}
                  </span>
                  {thread.clients?.[0] && (
                    <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-3">
                      {thread.clients[0].name}
                    </span>
                  )}
                </span>
                {thread.last_snippet && (
                  <span className="mt-0.5 block truncate text-small text-ink-3">
                    {thread.last_snippet}
                  </span>
                )}
                <span className={`mt-1 block ${meta}`}>{formatDateTime(thread.last_message_at)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
