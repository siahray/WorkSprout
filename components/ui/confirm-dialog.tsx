'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { Dialog } from './dialog'
import { btnDangerConfirm, btnSafeConfirm, btnSecondary } from '@/lib/ui'

export type ConfirmTone = 'destructive' | 'confirm'

export function ConfirmDialog({
  open,
  onOpenChange,
  title = 'Are you sure?',
  message,
  confirmLabel,
  pendingText,
  tone = 'destructive',
  confirmClassName,
  confirmType = 'submit',
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  message: string
  confirmLabel: ReactNode
  pendingText?: string
  tone?: ConfirmTone
  confirmClassName?: string
  confirmType?: 'submit' | 'button'
  onConfirm?: () => void
}) {
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const { pending } = useFormStatus()
  const isConfirm = tone === 'confirm'

  useEffect(() => {
    if (open) cancelRef.current?.focus()
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange} labelledBy={titleId}>
      <div className="flex flex-col items-center gap-4 p-6">
        <span
          className={`flex h-12 w-12 items-center justify-center rounded-full ${
            isConfirm ? 'bg-sprout-wash text-sprout-deep' : 'bg-danger-wash text-danger'
          }`}
        >
          {isConfirm ? (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          ) : (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
            </svg>
          )}
        </span>
        <div className="text-center">
          <h2 id={titleId} className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p suppressHydrationWarning className="mt-1 text-sm text-ink-2">
            {message}
          </p>
        </div>
        <div className="mt-1 flex w-full gap-3">
          <button ref={cancelRef} type="button" className={`${btnSecondary} flex-1`} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button
            type={confirmType}
            disabled={pending}
            className={`${confirmClassName ?? (isConfirm ? btnSafeConfirm : btnDangerConfirm)} flex-1 disabled:opacity-60`}
            onClick={onConfirm}
          >
            {pending && pendingText ? pendingText : confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
