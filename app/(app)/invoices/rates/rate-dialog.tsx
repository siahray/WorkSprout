'use client'

import { useCallback, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { RateForm, type RateDefaults } from './rate-form'
import { createServiceRate, updateServiceRate } from './actions'

// One dialog serves both add and edit — like the expense dialogs, the form
// only mounts while open so every open starts from clean state.
export function RateDialog({
  rate,
  defaultCurrency = 'PHP',
  label = 'Add rate',
  className,
}: {
  rate?: RateDefaults
  defaultCurrency?: string
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const editing = Boolean(rate?.id)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {label}
      </button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit rate' : 'Add a rate'}
        description={
          editing
            ? 'Update this rate card entry — invoices already sent keep their original amounts.'
            : 'Save a service you bill repeatedly so invoices fill in with one click.'
        }
        size="lg"
      >
        {open && (
          <RateForm
            action={editing ? updateServiceRate : createServiceRate}
            defaults={rate}
            defaultCurrency={defaultCurrency}
            submitLabel={editing ? 'Save changes' : 'Add rate'}
            onSuccess={close}
            onCancel={close}
          />
        )}
      </Modal>
    </>
  )
}
