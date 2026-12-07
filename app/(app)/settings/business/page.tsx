import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SettingsForm } from '../settings-form'
import { SettingsSubpage } from '../settings-shell'

export const metadata: Metadata = {
  title: 'Business Settings · WorkSprout',
}

export default async function BusinessSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, business_name, business_address, business_phone, currency, taxes')
    .eq('id', userId)
    .maybeSingle()

  return (
    <SettingsSubpage
      group="Business"
      title="Business & Invoice Defaults"
      description="Your sender details, charges, and optional late fees for invoices."
    >
      <SettingsForm defaults={profile ?? {}} />
    </SettingsSubpage>
  )
}
