'use client'

import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import { BackLinkContent, backLinkClass } from './back-link'

// Back/cancel controls on a form page ask before throwing away what was typed.
function useDiscardGuard(href: string) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  return {
    request: () => setOpen(true),
    dialog: (
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Discard changes?"
        message="Anything you have entered on this form will be lost."
        confirmLabel="Discard changes"
        confirmType="button"
        onConfirm={() => {
          setOpen(false)
          router.push(href)
        }}
      />
    ),
  }
}

export function DiscardChangesLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: ReactNode
}) {
  const { request, dialog } = useDiscardGuard(href)
  return (
    <>
      <button type="button" className={className} onClick={request}>
        {children}
      </button>
      {dialog}
    </>
  )
}

export function DiscardBackLink({ href, label }: { href: string; label: string }) {
  const { request, dialog } = useDiscardGuard(href)
  return (
    <>
      <button type="button" className={backLinkClass} onClick={request}>
        <BackLinkContent label={label} />
      </button>
      {dialog}
    </>
  )
}
