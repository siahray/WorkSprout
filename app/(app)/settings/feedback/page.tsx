import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { FeedbackForm } from '../../feedback/feedback-form'
import { SettingsSubpage } from '../settings-shell'

export const metadata: Metadata = {
  title: 'Send Feedback · WorkSprout',
}

export default async function FeedbackSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims?.sub) redirect('/login')

  return (
    <SettingsSubpage
      group="Support"
      title="Send Feedback"
      description="Found a bug or have an idea? We read every message during the beta."
    >
      <div className={`${card} p-6`}>
        <FeedbackForm page="/settings/feedback" />
      </div>
    </SettingsSubpage>
  )
}
