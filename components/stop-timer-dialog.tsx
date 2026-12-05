'use client'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'

export function StopTimerDialog({
  open,
  onOpenChange,
  label,
  elapsed,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  elapsed: string
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Stop Timer?"
      message={`Save ${label} with ${elapsed} elapsed as a time entry?`}
      confirmLabel="Stop & Save"
      tone="confirm"
      onConfirm={onConfirm}
    />
  )
}
