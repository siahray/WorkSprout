'use server'

import { revalidatePath } from 'next/cache'
import { logError } from '@/lib/log'
import { createClient } from '@/lib/supabase/server'
import { text, type FormState } from '@/lib/validation'

export type EnrollmentState = { error?: string; factorId?: string; qrCode?: string; secret?: string }

export async function startTwoFactorEnrollment(_prev: EnrollmentState): Promise<EnrollmentState> {
  const supabase = await createClient()

  // Drop stale unverified factors so re-running setup doesn't stack duplicates.
  const { data: factors } = await supabase.auth.mfa.listFactors()
  for (const factor of factors?.totp ?? []) {
    if (factor.status !== 'verified') {
      await supabase.auth.mfa.unenroll({ factorId: factor.id })
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'WorkSprout',
  })

  if (error || !data) {
    logError('two-factor enroll failed', { error })
    return { error: 'Could not start setup — please try again.' }
  }

  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

export async function confirmTwoFactorEnrollment(_prev: FormState, formData: FormData): Promise<FormState> {
  const factorId = text(formData, 'factor_id')
  const code = text(formData, 'code').replace(/\s/g, '')

  if (!factorId || !/^\d{6}$/.test(code)) {
    return { error: 'Enter the 6-digit code from your authenticator app.' }
  }

  const supabase = await createClient()
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId })
  if (challengeError || !challenge) {
    logError('two-factor challenge failed', { error: challengeError })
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

  revalidatePath('/settings/account')
  return { ok: 'Two-factor authentication is on. You will need your authenticator app at every sign-in.' }
}

export async function disableTwoFactor(_prev: FormState, formData: FormData): Promise<FormState> {
  const factorId = text(formData, 'factor_id')
  if (!factorId) return { error: 'Missing factor.' }

  const supabase = await createClient()
  const { error } = await supabase.auth.mfa.unenroll({ factorId })
  if (error) {
    logError('two-factor unenroll failed', { error })
    return { error: 'Could not turn off two-factor — please try again.' }
  }

  revalidatePath('/settings/account')
  return { ok: 'Two-factor authentication is off.' }
}
