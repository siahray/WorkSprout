import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { SettingsSubpage } from '../settings-shell'
import { AutomationCard } from './automation-card'

export const metadata: Metadata = {
  title: 'Automation · WorkSprout',
}

export default async function AutomationSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('automation_prefs')
    .eq('id', userId)
    .maybeSingle()

  return (
    <SettingsSubpage
      group="Automation"
      title="Automation"
      description="Control what WorkSprout does on a schedule. Everything here produces drafts and notifications — nothing is sent to clients automatically."
    >
      <AutomationCard prefs={parseAutomationPrefs(profile?.automation_prefs)} />
    </SettingsSubpage>
  )
}
