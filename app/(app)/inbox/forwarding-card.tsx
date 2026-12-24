'use client'

import { useState } from 'react'
import { btnSecondary, card } from '@/lib/ui'

// "Use your own email" — the no-OAuth path: clients (or the user) forward
// mail to the WorkSprout inbox address and it lands here threaded. Shown
// under the inbox header so the option is discoverable without docs.
export function ForwardingCard({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable (permissions, non-secure context) — the
      // address is selectable text anyway.
    }
  }

  return (
    <div className={`${card} mb-6 p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-body font-semibold text-ink">Use your own email</h2>
          <p className="mt-1 max-w-2xl text-small text-ink-2">
            Forward client mail to your WorkSprout address and it lands here, threaded and matched to your clients.
            Replies you send go out from this address.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <code className="rounded-control border border-line bg-canvas px-2.5 py-1.5 text-small text-ink">
            {address}
          </code>
          <button type="button" onClick={copy} className={`${btnSecondary} px-3 py-1.5 text-small`}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <div>
          <p className="text-meta font-medium text-ink-3">Gmail — auto-forward</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-small text-ink-2">
            <li>Settings → See all settings → Forwarding and POP/IMAP → add this address and verify it.</li>
            <li>Filters → create a filter for the client → choose “Forward it to” this address.</li>
          </ol>
        </div>
        <div>
          <p className="text-meta font-medium text-ink-3">Outlook — forward or redirect</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-small text-ink-2">
            <li>Settings → Mail → Forwarding → turn on forwarding to this address.</li>
            <li>Keep a copy in Outlook if you still want the mail there too.</li>
          </ol>
        </div>
      </div>
      <p className="mt-3 text-meta">
        One-off? Just hit Forward on any client thread and send it here — threading matches on the subject and
        headers.
      </p>
    </div>
  )
}
