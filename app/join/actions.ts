'use server'

import { logError } from '@/lib/log'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { betaSignupError } from '@/lib/beta-signup'
import { clientKey } from '@/lib/abuse-limit'
import { allowShared } from '@/lib/shared-rate-limit'

// `fullName` and `email` are echoed back on errors so the form keeps what the user typed.
export type JoinState = { error?: string; fullName?: string; email?: string }

export async function joinBeta(_prevState: JoinState, formData: FormData): Promise<JoinState> {
  const fullName = String(formData.get('full_name') ?? '').trim()
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const profession = String(formData.get('profession') ?? '').trim()
  const source = String(formData.get('source') ?? 'beta-landing').trim() || 'beta-landing'
  const consent = formData.get('consent')

  const fail = (error: string): JoinState => ({ error, fullName, email })

  if (consent !== 'on') {
    return fail('Please agree to the Terms of Service and Privacy Policy to join.')
  }

  if (!(await allowShared(`join:${clientKey(await headers())}`, 10, 10 * 60_000))) {
    return fail('Too many signups from this network — wait a few minutes and try again.')
  }

  const problem = betaSignupError({ fullName, email, profession, source })
  if (problem) return fail(problem)

  const supabase = await createClient()
  const { error } = await supabase.from('beta_signups').insert({
    email,
    full_name: fullName || null,
    profession,
    source,
  })

  if (error) {
    if (error.code === '23505') {
      return fail("You're already on the beta list with this email.")
    }
    logError('beta signup failed', { error })
    return fail('Something went wrong — please try again.')
  }

  redirect(`/join/success?email=${encodeURIComponent(email)}`)
}