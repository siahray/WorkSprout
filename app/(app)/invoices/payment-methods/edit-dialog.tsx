'use client'

import { useCallback, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { PaymentMethodForm, type PaymentMethodDefaults } from './payment-method-form'
import { btnGhost } from '@/lib/ui'

export function PaymentMethodEditDialog({ method }: { method: PaymentMethodDefaults }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${btnGhost} px-2.5! py-1.5! text-xs`}>
        Edit
      </button>

      <Modal open={open} onOpenChange={setOpen} title="Edit payment method" size="md">
        {open && <PaymentMethodForm method={method} onSuccess={close} onCancel={close} />}
      </Modal>
    </>
  )
}
