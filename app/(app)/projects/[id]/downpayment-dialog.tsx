'use client'

import { useActionState, useState } from 'react'
import { useSubmissionKey } from '@/lib/use-submission-key'
import { Modal } from '@/components/ui/modal'
import { requestDownPayment } from '../downpayment-actions'
import { money } from '@/lib/format'
import { btnPrimary, btnSecondary, focus } from '@/lib/ui'

const PERCENTS = [25, 50, 75] as const

// "Request down payment" — picks a percentage of the project's fixed price and
// drafts an invoice for it. The draft lands on the normal invoice page, so the
// freelancer can still edit lines, then send or share the payment link.
export function DownPaymentDialog({
  projectId,
  projectName,
  baseAmount,
  currency,
  triggerClassName = `${btnSecondary} ${focus}`,
}: {
  projectId: string
  projectName: string
  baseAmount: number
  currency: string
  triggerClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const [percent, setPercent] = useState<number>(50)
  const [state, formAction, pending] = useActionState(requestDownPayment, {})
  const submissionKey = useSubmissionKey(false)
  const amount = Math.round(baseAmount * percent) / 100

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        Request Down Payment
      </button>

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Request down payment"
        description={`Bill ${projectName} for a percentage of its fixed price before work starts.`}
      >
        <form action={formAction} className="space-y-5 p-6">
          <input type="hidden" name="project_id" value={projectId} />
          <input type="hidden" name="percent" value={percent} />
          <input type="hidden" name="submission_key" value={submissionKey} />

          <div>
            <p className="mb-2 text-sm font-medium text-ink-2">Amount</p>
            <div className="grid grid-cols-3 gap-2">
              {PERCENTS.map((p) => {
                const selected = p === percent
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPercent(p)}
                    aria-pressed={selected}
                    className={`rounded-control border px-3 py-2.5 text-sm font-semibold tabular-nums transition-colors ${focus} ${
                      selected
                        ? 'border-sprout bg-sprout-wash text-sprout-deep'
                        : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    {p}%
                    <span className="block text-xs font-medium text-ink-3">
                      {money(Math.round(baseAmount * p) / 100, currency)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <p className="rounded-control border border-line bg-canvas px-3 py-2.5 text-sm text-ink-2">
            Creates a <strong className="text-ink">draft invoice</strong> for{' '}
            <strong className="text-ink">{money(amount, currency)}</strong> — review and send it from the
            invoice page.
          </p>

          {state.error && <p className="text-sm font-medium text-danger">{state.error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className={btnPrimary}>
              {pending ? 'Creating…' : 'Create draft invoice'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}
