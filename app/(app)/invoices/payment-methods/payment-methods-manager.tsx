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
        <div className={`${card} overflow-hidden`}>
          <div className="overflow-x-auto">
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
                    <td className="px-5 py-3.5">
                      <a
                        href={`/payment-methods/${m.id}/qr`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block rounded-control ring-1 ring-line transition-shadow hover:ring-line-strong"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/payment-methods/${m.id}/qr`}
                          alt=""
                          className="h-10 w-10 rounded-control object-cover"
                        />
                      </a>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="rounded-chip bg-canvas px-2 py-0.5 text-xs font-medium text-ink-2">
                        {paymentMethodCategoryLabel(m.category)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-ink">{m.label}</td>
                    <td className="px-5 py-3.5 text-ink-2">
                      <span>{m.accountName}</span>
                      <span className="mx-1.5 text-ink-4">·</span>
                      <span className="font-mono text-xs text-ink-3">{m.accountNumber}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-2">
                        <PaymentMethodEditDialog method={m} />
                        <ConfirmAction
                          action={archivePaymentMethod}
                          id={m.id}
                          message={`Remove "${m.label}"? Clients will no longer see it on invoices.`}
                          className={`${btnDanger} px-2.5! py-1! text-xs`}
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
        </div>
      ) : (
        <div className={`${card} p-6 text-center text-sm text-ink-3`}>
          No payment methods yet — add one below.
        </div>
      )}

      <section className={`${card} space-y-5 p-6`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Add a payment method</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Upload a QR code and account details clients can pay to.
          </p>
        </div>
        <PaymentMethodForm />
      </section>
    </div>
  )
}
