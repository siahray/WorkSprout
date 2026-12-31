import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { DangerZone } from '../danger-zone'
import { EmailForm } from '../email-form'
import { PasswordForm } from '../password-form'
import { SettingsSubpage } from '../settings-shell'
import { TwoFactorCard, type TotpFactor } from './two-factor-card'

export const metadata: Metadata = {
  title: 'Account & Security · WorkSprout',
}

export default async function AccountSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const email = (claimsData?.claims?.email as string | undefined) ?? ''
  if (!claimsData?.claims?.sub) redirect('/login')

  const { data: factorData } = await supabase.auth.mfa.listFactors()
  const totpFactors: TotpFactor[] = (factorData?.totp ?? [])
    .filter((f) => f.status === 'verified')
    .map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null }))

  return (
    <SettingsSubpage
      group="Account"
      title="Email & Security"
      description="Manage your sign-in address, password, and account deletion."
    >
      <div className="space-y-6">
        <section className={`${card} space-y-5 p-6`}>
          <div>
            <h2 className="text-lg font-bold tracking-tight">Email</h2>
            <p className="mt-1 text-sm text-ink-2">
              Change the address you sign in with. A confirmation link goes to the new inbox.
            </p>
          </div>
          <EmailForm currentEmail={email} />
        </section>

        <section className={`${card} space-y-5 p-6`}>
          <div>
            <h2 className="text-lg font-bold tracking-tight">Password</h2>
            <p className="mt-1 text-sm text-ink-2">Change the password you use to sign in.</p>
          </div>
          <PasswordForm />
        </section>

        <section className={`${card} space-y-5 p-6`}>
          <div>
            <h2 className="text-lg font-bold tracking-tight">Two-factor authentication</h2>
            <p className="mt-1 text-sm text-ink-2">
              Require a code from your authenticator app in addition to your password at sign-in.
            </p>
          </div>
          <TwoFactorCard factors={totpFactors} />
        </section>

        <section className={`${card} space-y-5 border-danger/25 p-6`}>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-danger">Danger Zone</h2>
            <p className="mt-1 text-sm text-ink-2">
              Permanently delete your account and everything in it.
            </p>
          </div>
          <DangerZone />
        </section>
      </div>
    </SettingsSubpage>
  )
}
