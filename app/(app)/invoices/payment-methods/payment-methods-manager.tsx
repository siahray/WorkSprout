'use client'

import { ConfirmAction } from '@/components/ui/confirm-action'
import { PaymentMethodEditDialog } from './edit-dialog'
import { PaymentMethodForm, type PaymentMethodDefaults } from './payment-method-form'
import { archivePaymentMethod } from './actions'
import { paymentMethodCategoryLabel } from '@/lib/payment-methods'
import { btnDanger, card, rowHover, tableHead, th } from '@/lib/ui'

export function PaymentMethodsManager({ methods }: { methods: PaymentMethodDefaults[] }) {
  return (
    <div className="space-y-6">
      {methods.length > 0 ? (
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
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <PaymentMethodEditDialog method={m} />
                      <ConfirmAction
                        action={archivePaymentMethod}
                        id={m.id}
                        message={`Remove "${m.label}"? Clients will no longer see it on invoices.`}
                        className={`${btnDanger} px-2.5! py-1.5! text-xs`}
                      >
                        Remove
                      </ConfirmAction>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={`${card} p-6 text-center text-sm text-ink-2`}>
          No payment methods yet — add one below.
        </div>
      )}

      <div className={`${card} p-5`}>
        <h3 className="mb-4 text-lg font-bold tracking-tight">Add a payment method</h3>
        <PaymentMethodForm />
      </div>
    </div>
  )
}
