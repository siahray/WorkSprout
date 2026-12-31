import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { AppShell } from '@/components/app-shell'
import { isNotificationMuted } from '@/lib/notifications'

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims

  if (!claims) redirect('/login')

  // Independent of each other, so they go out together: the layout blocks the
  // first paint, and one round trip to Sydney is worth not paying twice.
  const [{ data: aal }, profileRes, activeRes, unreadRes] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.from('profiles').select('full_name, business_name, notification_prefs').eq('id', claims.sub).maybeSingle(),
    supabase
      .from('time_entries')
      .select('id, start_time, paused_at, paused_seconds, task:tasks(title, project:projects(name))')
      .is('end_time', null)
      .maybeSingle(),
    supabase.from('notifications').select('kind').is('read_at', null).limit(500),
  ])

  // Accounts with a verified authenticator factor must finish sign-in at aal2.
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') redirect('/login/verify')

  const { data: profile } = profileRes
  const { data: active } = activeRes
  const { data: unreadRows } = unreadRes

  const task = active?.task as unknown as
    | { title: string; project: { name: string } | null }
    | null
    | undefined
  const label = task?.project?.name ? `${task.project.name} · ${task.title}` : task?.title ?? 'Timer running'

  return (
    <AppShell
      email={claims.email ?? ''}
      name={profile?.business_name || profile?.full_name || ''}
      active={
        active
          ? {
              id: active.id,
              startTime: active.start_time,
              pausedAt: active.paused_at,
              pausedSeconds: active.paused_seconds ?? 0,
              label,
            }
          : null
      }
      unreadNotifications={(unreadRows ?? []).filter(
        (n) => !isNotificationMuted(profile?.notification_prefs, n.kind),
      ).length}
    >
      {children}
    </AppShell>
  )
}
