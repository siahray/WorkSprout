'use client'

import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { ConfirmDialog, type ConfirmTone } from './confirm-dialog'
import { startRowDeleteAnimation } from '@/lib/row-delete-animation'
import { btnDanger } from '@/lib/ui'

export function ConfirmSubmit({
  children,
  confirmLabel,
  message,
  title,
  pendingText,
  tone = 'destructive',
  confirmClassName,
  className,
}: {
  children: ReactNode
  confirmLabel?: ReactNode
  message: string
  title?: string
  pendingText?: string
  tone?: ConfirmTone
  confirmClassName?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const resolvedLabel =
    confirmLabel ??
    (typeof children === 'string' || typeof children === 'number'
      ? children
      : tone === 'confirm'
        ? 'Confirm'
        : 'Delete')

  return (
    <>
      <button ref={triggerRef} type="button" className={className ?? btnDanger} onClick={() => setOpen(true)}>
        {children}
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        message={message}
        confirmLabel={resolvedLabel}
        pendingText={pendingText}
        tone={tone}
        confirmClassName={confirmClassName}
        onConfirm={() => {
          if (tone === 'destructive') {
            startRowDeleteAnimation(triggerRef.current?.closest('tr'))
          }
          setOpen(false)
        }}
      />
    </>
  )
}
