import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { VerifyForm } from './verify-form'

export const metadata: Metadata = {
  title: 'Two-factor verification · WorkSprout',
  robots: { index: false, follow: false },
}

export default async function VerifyTwoFactorPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims?.sub) redirect('/login')

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel === 'aal2') redirect('/dashboard')

  const { data: factors } = await supabase.auth.mfa.listFactors()
  const factor = factors?.totp?.find((f) => f.status === 'verified')
  if (!factor) redirect('/login')

  return (
    <main className="flex min-h-screen items-center bg-canvas py-10">
      <VerifyForm factorId={factor.id} />
    </main>
  )
}
