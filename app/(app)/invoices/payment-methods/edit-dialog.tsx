'use client'

import { useCallback, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { PaymentMethodForm, type PaymentMethodDefaults } from './payment-method-form'
import { btnSecondary } from '@/lib/ui'

export function PaymentMethodEditDialog({ method }: { method: PaymentMethodDefaults }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${btnSecondary} px-2.5! py-1! text-xs`}>
        Edit
      </button>

      <Modal open={open} onOpenChange={setOpen} title="Edit payment method" size="md">
        {open && <PaymentMethodForm method={method} onSuccess={close} onCancel={close} />}
      </Modal>
    </>
  )
}
