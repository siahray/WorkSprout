'use server'

import { redirect } from 'next/navigation'
import { logError } from '@/lib/log'
import { createClient } from '@/lib/supabase/server'
import { text, type FormState } from '@/lib/validation'

export async function verifyLoginTwoFactor(_prev: FormState, formData: FormData): Promise<FormState> {
  const factorId = text(formData, 'factor_id')
  const code = text(formData, 'code').replace(/\s/g, '')

  if (!factorId || !/^\d{6}$/.test(code)) {
    return { error: 'Enter the 6-digit code from your authenticator app.' }
  }

  const supabase = await createClient()
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId })
  if (challengeError || !challenge) {
    logError('two-factor login challenge failed', { error: challengeError })
    return { error: 'Could not verify the code — please try again.' }
  }

  const { error } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  })
  if (error) {
    return { error: 'That code did not work — check your authenticator app and try again.' }
  }

  redirect('/dashboard')
}
