'use client'

import { useActionState } from 'react'
import { Logo } from '@/components/logo'
import { LogoMark } from '@/components/logo-mark'
import { BackLink } from '@/components/ui/back-link'
import { display } from '@/lib/fonts'
import { alertError, btnMango, input, label } from '@/lib/ui'
import { verifyLoginTwoFactor } from './actions'

export function VerifyForm({ factorId }: { factorId: string }) {
  const [state, formAction, pending] = useActionState(verifyLoginTwoFactor, {})

  return (
    <div className="mx-auto w-full max-w-md px-6">
      <div className="mb-8 flex items-center justify-between">
        <Logo />
        <BackLink href="/login" label="Back" />
      </div>

      <form action={formAction} aria-busy={pending} className="rounded-panel border border-line bg-panel p-8 shadow-overlay">
        <h1 className={`${display.className} text-3xl font-extrabold tracking-tight`}>Two-factor check</h1>
        <p className="mt-1.5 text-ink-2">
          Enter the 6-digit code from your authenticator app to finish signing in.
        </p>

        <div className="mt-7">
          <input type="hidden" name="factor_id" value={factorId} />
          <label htmlFor="code" className={`mb-1.5 ${label}`}>
            Authentication code
          </label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            placeholder="123456"
            disabled={pending}
            className={`${input} tracking-[0.4em]`}
          />
        </div>

        {state.error && (
          <p role="alert" className={`mt-5 ${alertError}`}>
            {state.error}
          </p>
        )}

        <button type="submit" disabled={pending} className={`mt-7 w-full ${btnMango}`}>
          {pending ? <LogoMark size={18} className="ws-pulse" /> : null}
          {pending ? 'Verifying…' : 'Verify'}
        </button>
      </form>
    </div>
  )
}
