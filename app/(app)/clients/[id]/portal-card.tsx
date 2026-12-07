'use client'

import { useActionState, useState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { enableClientPortal, regeneratePortalCode, disableClientPortal } from '../actions'
import { btnGhost, btnSecondary, card } from '@/lib/ui'
import type { FormState } from '@/lib/validation'

function CopyableCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 overflow-x-auto rounded-control bg-ink px-3 py-2 text-center font-mono text-sm tracking-wider text-white">
        {value}
      </code>
      <button type="button" onClick={copy} className={btnGhost}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

export function ClientPortalCard({
  id,
  portalCode,
  portalEnabled,
}: {
  id: string
  portalCode: string | null
  portalEnabled: boolean
}) {
  const [enableState, enableAction] = useActionState<FormState, FormData>(enableClientPortal, {})

  return (
    <section className={`${card} p-5`}>
      <h2 className="text-sm font-semibold text-ink-2">Client Portal</h2>

      {portalEnabled && portalCode ? (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Give this client this code — no account needed. They enter it at{' '}
            <code className="font-mono text-xs">worksprout.com/portal</code> to see their projects,
            invoices and next call.
          </p>
          <div className="mt-3">
            <CopyableCode value={portalCode} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ConfirmAction
              action={regeneratePortalCode}
              id={id}
              message="Replace this code with a new one? The old code stops working immediately."
              className={btnSecondary}
            >
              Regenerate Code
            </ConfirmAction>
            <ConfirmAction
              action={disableClientPortal}
              id={id}
              message="Turn off the client portal? Their code stops working immediately."
              className={btnSecondary}
            >
              Disable
            </ConfirmAction>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2">
            Give this client a code to check their projects, invoices and next call without an
            account.
          </p>
          <form action={enableAction} className="mt-3">
            <input type="hidden" name="id" value={id} />
            <button type="submit" className={btnSecondary}>
              Enable client portal
            </button>
          </form>
          {enableState.error && (
            <p role="alert" className="mt-2 text-xs font-medium text-danger">
              {enableState.error}
            </p>
          )}
        </>
      )}
    </section>
  )
}
