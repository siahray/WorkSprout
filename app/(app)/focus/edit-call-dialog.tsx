'use client'

import { useCallback, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { callManilaDate, callManilaTime, type CallListItem } from '@/lib/call'
import { btnGhost, focus } from '@/lib/ui'
import { CallForm } from './call-form'

export function EditCallDialog({
  call,
  clients,
}: {
  call: CallListItem
  clients: { id: string; name: string }[]
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${btnGhost} px-2.5! py-1.5! text-xs ${focus}`}
      >
        Edit
      </button>

      <Modal open={open} onOpenChange={setOpen} title="Edit call" description={call.title} size="lg">
        {open && (
          <CallForm
            clients={clients}
            call={{
              id: call.id,
              title: call.title,
              date: callManilaDate(call.scheduledAt),
              time: callManilaTime(call.scheduledAt),
              durationMinutes: call.durationMinutes,
              clientId: call.clientId,
              location: call.location,
              notes: call.notes,
            }}
            onSuccess={close}
            onCancel={close}
          />
        )}
      </Modal>
    </>
  )
}
