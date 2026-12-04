import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { siteUrl } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { CalendarCard } from '../calendar-card'
import { SettingsSubpage } from '../settings-shell'

export const metadata: Metadata = {
  title: 'Calendar Sync · WorkSprout',
}

export default async function CalendarSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const [{ data: profile }, base] = await Promise.all([
    supabase.from('profiles').select('calendar_token').eq('id', userId).maybeSingle(),
    siteUrl(),
  ])

  const calendarToken = (profile?.calendar_token as string | null) ?? null
  const feedUrl = calendarToken && base ? `${base}/api/calendar/${calendarToken}.ics` : null

  return (
    <SettingsSubpage
      group="Automation"
      title="Calendar Sync"
      description="Subscribe to your scheduled calls from an external calendar app."
    >
      <CalendarCard feedUrl={feedUrl} />
    </SettingsSubpage>
  )
}
