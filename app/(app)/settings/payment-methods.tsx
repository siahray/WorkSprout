'use client'

import { useActionState, useEffect, useRef } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { createPaymentMethod, archivePaymentMethod } from './actions'
import { PAYMENT_METHOD_CATEGORIES, QR_ACCEPT, paymentMethodCategoryLabel } from '@/lib/payment-methods'
import { alertError, alertOk, btnDanger, input, rowHover, th, tableHead } from '@/lib/ui'

export type PaymentMethodRow = {
  id: string
  category: string
  label: string
  accountName: string
  accountNumber: string
}

export function PaymentMethodsCard({ methods }: { methods: PaymentMethodRow[] }) {
  const [state, action, pending] = useActionState(createPaymentMethod, {})
  const formRef = useRef<HTMLFormElement>(null)

  // Each successful submit returns a fresh `ok` message; clear the form then.
  useEffect(() => {
    if (state.ok) formRef.current?.reset()
  }, [state])

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-bold tracking-tight">Payment methods</h3>
        <p className="mt-1 text-sm text-ink-2">
          Add a QR code for an e-wallet or online bank. Clients scan it from an invoice, pay you
          directly, then submit the transfer details here for you to confirm.
        </p>
      </div>

      {methods.length > 0 && (
        <div className="overflow-x-auto rounded-panel border border-line">
          <table className="w-full text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th className={th}>
                  <span className="sr-only">QR</span>
                </th>
                <th className={th}>Category</th>
                <th className={th}>Label</th>
                <th className={th}>Account</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {methods.map((m) => (
                <tr key={m.id} className={rowHover}>
                  <td className="px-5 py-3">
                    <a href={`/payment-methods/${m.id}/qr`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/payment-methods/${m.id}/qr`}
                        alt=""
                        className="h-10 w-10 rounded-control border border-line object-cover"
                      />
                    </a>
                  </td>
                  <td className="px-5 py-3 text-ink-2">{paymentMethodCategoryLabel(m.category)}</td>
                  <td className="px-5 py-3 font-medium">{m.label}</td>
                  <td className="px-5 py-3 text-ink-2">
                    {m.accountName} · {m.accountNumber}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <ConfirmAction
                      action={archivePaymentMethod}
                      id={m.id}
                      message={`Remove "${m.label}"? Clients will no longer see it on invoices.`}
                      className={`${btnDanger} px-2.5! py-1.5! text-xs`}
                    >
                      Remove
                    </ConfirmAction>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form ref={formRef} action={action} aria-busy={pending} className="space-y-4 rounded-panel border border-line p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="category">
            <select id="category" name="category" required defaultValue="" className={input}>
              <option value="" disabled>
                Choose one
              </option>
              {PAYMENT_METHOD_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Label" htmlFor="label" hint='e.g. "GCash" or "BDO Savings"'>
            <input id="label" name="label" type="text" required maxLength={60} className={input} />
          </Field>
          <Field label="Account name" htmlFor="account_name">
            <input id="account_name" name="account_name" type="text" required maxLength={120} className={input} />
          </Field>
          <Field label="Account number" htmlFor="account_number">
            <input id="account_number" name="account_number" type="text" required maxLength={60} className={input} />
          </Field>
        </div>

        <Field label="QR code" htmlFor="qr_code" hint="PNG, JPG or WebP, up to 5 MB.">
          <input id="qr_code" name="qr_code" type="file" accept={QR_ACCEPT} required className={input} />
        </Field>

        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}
        {state.ok && <p className={alertOk}>{state.ok}</p>}

        <SubmitButton pendingText="Adding…">Add payment method</SubmitButton>
      </form>
    </div>
  )
}
