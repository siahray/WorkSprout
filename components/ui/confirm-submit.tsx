'use client'

import type { ReactNode } from 'react'
import { useState } from 'react'
import { ConfirmDialog, type ConfirmTone } from './confirm-dialog'
import { btnDanger } from '@/lib/ui'

export function ConfirmSubmit({
  children,
  message,
  title,
  pendingText,
  tone = 'destructive',
  confirmClassName,
  className,
}: {
  children: ReactNode
  message: string
  title?: string
  pendingText?: string
  tone?: ConfirmTone
  confirmClassName?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className={className ?? btnDanger} onClick={() => setOpen(true)}>
        {children}
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        message={message}
        confirmLabel={children}
        pendingText={pendingText}
        tone={tone}
        confirmClassName={confirmClassName}
        onConfirm={() => setOpen(false)}
      />
    </>
  )
}
