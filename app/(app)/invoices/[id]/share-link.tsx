'use client'

import { useState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { rotateInvoiceLink } from '../actions'
import { btnGhost, btnSecondary, input } from '@/lib/ui'

export function InvoiceShareLink({ id, url }: { id: string; url: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable — the URL remains selectable.
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex gap-2">
        <input readOnly value={url} onFocus={(e) => e.target.select()} className={`${input} font-mono text-xs`} aria-label="Invoice payment link" />
        <button type="button" onClick={copy} className={`${btnSecondary} shrink-0 px-3 py-2! text-sm`}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <ConfirmAction
        action={rotateInvoiceLink}
        id={id}
        title="Rotate payment link?"
        message="The current link stops working immediately — anyone holding it loses access. Send the invoice again to give the client the new URL."
        pendingText="Rotating…"
        className={`${btnGhost} px-3! py-1.5! text-xs text-danger hover:bg-danger-wash`}
        okClassName="rounded-chip border border-sprout/25 bg-sprout-wash px-2.5 py-1 text-xs font-semibold text-sprout-deep"
      >
        Rotate link
      </ConfirmAction>
    </div>
  )
}
