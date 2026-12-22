'use client'

import { useActionState, useState } from 'react'
import { submitPaymentClaim } from './pay-actions'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { paymentMethodCategoryLabel, type PaymentMethod } from '@/lib/payment-methods'
import { CURRENCIES } from '@/lib/currency'
import { alertError, btnPrimary, btnSecondary, card, focus, input } from '@/lib/ui'

// One click to blow the QR up to a size that's actually easy to scan from a
// phone camera held over a monitor.
function QrLightbox({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`shrink-0 rounded-control ${focus}`}
        aria-label={`Enlarge ${alt}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          className="h-32 w-32 cursor-zoom-in rounded-control border border-line bg-white object-contain transition hover:opacity-90"
        />
      </button>

      <Dialog open={open} onOpenChange={setOpen} size="lg">
        <div className="p-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="mx-auto h-auto w-full max-w-sm rounded-control bg-white object-contain" />
          <button type="button" onClick={() => setOpen(false)} className={`mt-5 ${btnSecondary}`}>
            Close
          </button>
        </div>
      </Dialog>
    </>
  )
}

export function PayForm({
  token,
  methods,
  defaultAmount,
  invoiceCurrency,
}: {
  token: string
  methods: PaymentMethod[]
  defaultAmount: number
  invoiceCurrency: string
}) {
  const [state, action, pending] = useActionState(submitPaymentClaim, {})
  const [selectedId, setSelectedId] = useState(methods[0]?.id ?? '')
  const selected = methods.find((m) => m.id === selectedId) ?? methods[0]

  if (state.ok) {
    return (
      <section className={`${card} p-6 text-center`}>
        <p className="font-semibold text-sprout-deep">Payment submitted</p>
        <p className="mt-1 text-sm text-ink-2">
          Thanks — we&rsquo;ll check it against what arrived and confirm it on this invoice shortly.
        </p>
      </section>
    )
  }

  return (
    <section className={`${card} p-6`}>
      <h2 className="font-semibold">Pay this invoice</h2>
      <p className="mt-1 text-sm text-ink-2">
        Scan the QR code below to pay, then tell us what you sent so we can confirm it.
      </p>

      {methods.length > 1 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {methods.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedId(m.id)}
              className={`${m.id === selectedId ? 'border-sprout bg-sprout-wash' : 'border-line-strong bg-panel'} rounded-control border px-3 py-1.5 text-sm font-medium ${focus}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-panel bg-canvas p-4">
          <QrLightbox src={`/i/${token}/qr/${selected.id}`} alt={`${selected.label} QR code`} />
          <dl className="space-y-1 text-sm">
            <div>
              <dt className="text-ink-3">{paymentMethodCategoryLabel(selected.category)}</dt>
              <dd className="font-semibold">{selected.label}</dd>
            </div>
            <div>
              <dt className="text-ink-3">Account name</dt>
              <dd className="font-medium">{selected.accountName}</dd>
            </div>
            <div>
              <dt className="text-ink-3">Account number</dt>
              <dd className="font-medium">{selected.accountNumber}</dd>
            </div>
          </dl>
        </div>
      )}

      <form action={action} aria-busy={pending} className="mt-5 space-y-4">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="payment_method_id" value={selected?.id ?? ''} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your account name" htmlFor="sender_account_name">
            <input id="sender_account_name" name="sender_account_name" type="text" required maxLength={120} className={input} />
          </Field>
          <Field label="Your account number" htmlFor="sender_account_number">
            <input id="sender_account_number" name="sender_account_number" type="text" required maxLength={60} className={input} />
          </Field>
          <Field label="Reference / transaction number" htmlFor="reference_number">
            <input id="reference_number" name="reference_number" type="text" required maxLength={100} className={input} />
          </Field>
          <Field label="Amount sent" htmlFor="amount">
            <input
              id="amount"
              name="amount"
              type="text"
              inputMode="decimal"
              required
              defaultValue={defaultAmount > 0 ? defaultAmount.toFixed(2) : ''}
              className={input}
            />
          </Field>
          <Field
            label="Currency sent in"
            htmlFor="currency"
            hint={`If this differs from ${invoiceCurrency}, it's converted at today's rate.`}
          >
            <select id="currency" name="currency" defaultValue={invoiceCurrency} className={input}>
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Screenshot of the payment" htmlFor="screenshot" hint="Image, up to 10 MB.">
          <input id="screenshot" name="screenshot" type="file" accept="image/*" required className={input} />
        </Field>

        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}

        <SubmitButton pendingText="Submitting…" className={btnPrimary}>
          Submit payment
        </SubmitButton>
      </form>
    </section>
  )
}
