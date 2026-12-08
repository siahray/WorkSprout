import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SettingsSubpage } from '../settings-shell'
import { NotificationPrefsForm } from './notification-prefs-form'
import type { NotificationPrefs } from '@/lib/notifications'

export const metadata: Metadata = {
  title: 'Notifications · WorkSprout',
}

export default async function NotificationsSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('notification_prefs')
    .eq('id', userId)
    .maybeSingle()

  const prefs = (profile?.notification_prefs ?? {}) as NotificationPrefs

  return (
    <SettingsSubpage
      group="Account"
      title="Notifications"
      description="Choose which updates appear in your notification feed and the bell counter."
    >
      <NotificationPrefsForm prefs={prefs} />
    </SettingsSubpage>
  )
}
