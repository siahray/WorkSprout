import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ActionButton } from '@/components/ui/action-button'
import { SubmitButton } from '@/components/ui/submit-button'
import { markAllNotificationsRead, markNotificationRead, openNotification } from './actions'
import { formatDateTime } from '@/lib/format'
import { filterMutedNotifications, type NotificationPrefs } from '@/lib/notifications'
import { btnGhost, btnSecondary, card, focus, meta } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Notifications · WorkSprout',
}

type NotificationRow = {
  id: string
  kind: string
  title: string
  body: string | null
  href: string | null
  read_at: string | null
  created_at: string
}

export default async function NotificationsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const [{ data }, { data: profile }] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, kind, title, body, href, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('profiles').select('notification_prefs').eq('id', claimsData.claims.sub).maybeSingle(),
  ])

  const prefs = (profile?.notification_prefs ?? {}) as NotificationPrefs
  const notifications = filterMutedNotifications((data ?? []) as NotificationRow[], prefs).slice(0, 50)
  const hasUnread = notifications.some((n) => !n.read_at)

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Reminders, payment claims, and automation updates land here."
      >
        {hasUnread && (
          <form action={markAllNotificationsRead}>
            <SubmitButton pendingText="Marking…" className={btnSecondary}>
              Mark all read
            </SubmitButton>
          </form>
        )}
      </PageHeader>

      {notifications.length === 0 ? (
        <EmptyState
          title="All quiet"
          description="Nothing yet — payment claims, call reminders, and your daily brief will show up here."
        />
      ) : (
        <div className={`${card} divide-y divide-line overflow-hidden`}>
          {notifications.map((n) => {
            const unread = !n.read_at
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${unread ? 'bg-mango' : 'bg-transparent'}`}
                />
                <span className="min-w-0 flex-1">
                  <span className={`block text-body ${unread ? 'font-semibold text-ink' : 'font-medium text-ink-2'}`}>
                    {n.title}
                  </span>
                  {n.body && (
                    <span className="mt-0.5 block text-small text-ink-3">{n.body}</span>
                  )}
                  <span className={`mt-1 block ${meta}`}>{formatDateTime(n.created_at)}</span>
                </span>
              </>
            )
            return (
              <div key={n.id} className="flex items-start gap-3 px-5 py-4">
                {n.href ? (
                  unread ? (
                    <form action={openNotification} className="min-w-0 flex-1">
                      <input type="hidden" name="id" value={n.id} />
                      <input type="hidden" name="href" value={n.href} />
                      <button
                        type="submit"
                        className={`flex w-full min-w-0 items-start gap-3 rounded-control text-left transition-colors hover:bg-canvas ${focus}`}
                      >
                        {content}
                      </button>
                    </form>
                  ) : (
                    <Link
                      href={n.href}
                      className={`flex min-w-0 flex-1 items-start gap-3 rounded-control transition-colors hover:bg-canvas ${focus}`}
                    >
                      {content}
                    </Link>
                  )
                ) : (
                  <div className="flex min-w-0 flex-1 items-start gap-3">{content}</div>
                )}
                {unread && (
                  <ActionButton
                    action={markNotificationRead}
                    id={n.id}
                    pendingText="…"
                    className={btnGhost}
                  >
                    Mark read
                  </ActionButton>
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
