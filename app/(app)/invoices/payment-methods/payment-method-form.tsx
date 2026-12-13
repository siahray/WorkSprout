'use client'

import { useActionState, useEffect, useId } from 'react'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { createPaymentMethod, updatePaymentMethod } from './actions'
import { PAYMENT_METHOD_CATEGORIES, QR_ACCEPT } from '@/lib/payment-methods'
import { alertError, alertOk, btnMango, btnSecondary, input } from '@/lib/ui'

export type PaymentMethodDefaults = {
  id: string
  category: string
  label: string
  accountName: string
  accountNumber: string
}

// Backs both flows: add a payment method, and edit one already on file.
export function PaymentMethodForm({
  method,
  onSuccess,
  onCancel,
}: {
  method?: PaymentMethodDefaults
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const [state, formAction, pending] = useActionState(method ? updatePaymentMethod : createPaymentMethod, {})
  const uid = useId()
  const fieldId = (name: string) => `${uid}-${name}`

  useEffect(() => {
    if (state.ok) onSuccess?.()
  }, [state, onSuccess])

  return (
    <form action={formAction} aria-busy={pending} className="space-y-4">
      {method && <input type="hidden" name="id" value={method.id} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor={fieldId('category')}>
          <select
            id={fieldId('category')}
            name="category"
            required
            defaultValue={method?.category ?? ''}
            className={input}
          >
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
        <Field label="Label" htmlFor={fieldId('label')} hint='e.g. "GCash" or "BDO Savings"'>
          <input
            id={fieldId('label')}
            name="label"
            type="text"
            required
            maxLength={60}
            defaultValue={method?.label ?? ''}
            className={input}
          />
        </Field>
        <Field label="Account Name" htmlFor={fieldId('account_name')}>
          <input
            id={fieldId('account_name')}
            name="account_name"
            type="text"
            required
            maxLength={120}
            defaultValue={method?.accountName ?? ''}
            className={input}
          />
        </Field>
        <Field label="Account Number" htmlFor={fieldId('account_number')}>
          <input
            id={fieldId('account_number')}
            name="account_number"
            type="text"
            required
            maxLength={60}
            defaultValue={method?.accountNumber ?? ''}
            className={input}
          />
        </Field>
      </div>

      <Field
        label="QR Code"
        htmlFor={fieldId('qr_code')}
        hint={method ? 'Leave blank to keep the current QR code.' : 'PNG, JPG or WebP, up to 5 MB.'}
      >
        <input
          id={fieldId('qr_code')}
          name="qr_code"
          type="file"
          accept={QR_ACCEPT}
          required={!method}
          className={`${input} cursor-pointer py-1.5! text-sm text-ink-2 file:mr-3 file:cursor-pointer file:rounded-chip file:border file:border-line-strong file:bg-canvas file:px-3 file:py-1 file:text-xs file:font-semibold file:text-ink file:transition-colors hover:file:bg-line/40`}
        />
      </Field>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}
      {state.ok && !onCancel && <p className={alertOk}>{state.ok}</p>}

      {onCancel ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
          <SubmitButton pendingText="Saving…" className={btnMango}>
            Save Changes
          </SubmitButton>
        </div>
      ) : (
        <SubmitButton pendingText="Adding…">Add Payment Method</SubmitButton>
      )}
    </form>
  )
}
