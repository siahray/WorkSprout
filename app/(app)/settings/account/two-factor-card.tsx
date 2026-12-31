'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { alertError, alertOk, btnDanger, btnSecondary, focus, input } from '@/lib/ui'
import {
  confirmTwoFactorEnrollment,
  disableTwoFactor,
  startTwoFactorEnrollment,
} from './two-factor-actions'

export type TotpFactor = { id: string; friendlyName: string | null }

export function TwoFactorCard({ factors }: { factors: TotpFactor[] }) {
  const [enrollment, startEnrollment] = useActionState(startTwoFactorEnrollment, {})
  const [confirmState, confirmAction] = useActionState(confirmTwoFactorEnrollment, {})
  const [disableState, disableAction] = useActionState(disableTwoFactor, {})
  const [dismissed, setDismissed] = useState<string | null>(null)

  const enabled = factors.length > 0
  const pending = enrollment.factorId && dismissed !== enrollment.factorId ? enrollment : null

  return (
    <div className="space-y-5">
      {enabled ? (
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-body font-medium text-ink">Enabled</p>
            <p className="mt-1 text-small text-ink-2">
              Your account asks for a code from your authenticator app at every sign-in.
            </p>
          </div>
          <form action={disableAction}>
            <input type="hidden" name="factor_id" value={factors[0].id} />
            <SubmitButton pendingText="Turning off…" className={btnDanger}>
              Turn off
            </SubmitButton>
          </form>
        </div>
      ) : pending ? (
        <div className="space-y-5">
          <div>
            <p className="text-body font-medium text-ink">Scan this QR code</p>
            <p className="mt-1 text-small text-ink-2">
              Open your authenticator app (1Password, Authy, Google Authenticator…) and add an account,
              then enter the 6-digit code it shows.
            </p>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <div
              className="rounded-control border border-line bg-white p-3 [&>svg]:block"
              dangerouslySetInnerHTML={{ __html: pending.qrCode ?? '' }}
            />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="text-meta font-medium text-ink-3">Can&apos;t scan? Enter this key manually:</p>
                <code className="mt-1 block break-all rounded-control bg-canvas px-3 py-2 font-mono text-small text-ink">
                  {pending.secret}
                </code>
              </div>
              <form action={confirmAction} className="space-y-3">
                <input type="hidden" name="factor_id" value={pending.factorId} />
                <Field label="6-digit code" htmlFor="two-factor-code">
                  <input
                    id="two-factor-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    placeholder="123456"
                    className={`${input} max-w-40 tracking-[0.4em]`}
                  />
                </Field>
                {confirmState.error && <p role="alert" className={alertError}>{confirmState.error}</p>}
                {confirmState.ok && <p className={alertOk}>{confirmState.ok}</p>}
                <div className="flex gap-3">
                  <SubmitButton pendingText="Verifying…">Verify &amp; enable</SubmitButton>
                  <button
                    type="button"
                    onClick={() => setDismissed(pending.factorId ?? 'x')}
                    className={`rounded-control px-3 py-2 text-small font-medium text-ink-2 hover:bg-canvas hover:text-ink ${focus}`}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-body font-medium text-ink">Off</p>
            <p className="mt-1 text-small text-ink-2">
              Add a second step at sign-in so a stolen password isn&apos;t enough to get in.
            </p>
          </div>
          <form action={startEnrollment}>
            <SubmitButton pendingText="Setting up…" className={btnSecondary}>
              Enable
            </SubmitButton>
          </form>
        </div>
      )}

      {enrollment.error && <p role="alert" className={alertError}>{enrollment.error}</p>}
      {disableState.error && <p role="alert" className={alertError}>{disableState.error}</p>}
      {disableState.ok && <p className={alertOk}>{disableState.ok}</p>}
    </div>
  )
}
