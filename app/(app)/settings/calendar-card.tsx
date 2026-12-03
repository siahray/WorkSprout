'use client'

import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { ActionButton } from '@/components/ui/action-button'
import {
  disableCalendarFeed,
  enableCalendarFeed,
  resetCalendarToken,
} from './actions'
import { alertError, alertOk, btnGhost, btnSecondary, input } from '@/lib/ui'

function BusyLabel({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus()
  return <>{pending ? '…' : children}</>
}

export function CalendarCard({ feedUrl }: { feedUrl: string | null }) {
  const [enableState, enableAction] = useActionState(enableCalendarFeed, {})
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (!feedUrl) return
    try {
      await navigator.clipboard.writeText(feedUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable — the URL remains selectable.
    }
  }

  return (
    <div className="rounded-card border border-line bg-panel p-5">
      <h3 className="text-lg font-bold tracking-tight">Calendar sync</h3>
      <p className="mt-1 text-sm text-ink-2">
        Subscribe to your calls from Google Calendar, Apple Calendar, or Outlook. The feed is
        read-only and updates whenever your calendar app refreshes it.
      </p>

      {feedUrl ? (
        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <input
              readOnly
              value={feedUrl}
              onFocus={(e) => e.target.select()}
              className={`${input} font-mono text-xs`}
              aria-label="Calendar feed URL"
            />
            <button type="button" onClick={copy} className={`${btnSecondary} shrink-0 px-3 py-2! text-sm`}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton action={resetCalendarToken} id="calendar" pendingText="Resetting…" className={`${btnGhost} px-3 py-1.5! text-sm`}>
              Reset link
            </ActionButton>
            <ActionButton action={disableCalendarFeed} id="calendar" pendingText="Disabling…" className={`${btnGhost} px-3 py-1.5! text-sm`}>
              Disable feed
            </ActionButton>
          </div>
          <p className="text-xs text-ink-3">
            Resetting or disabling breaks existing subscriptions — they will stop updating until
            you re-subscribe with the new URL.
          </p>
        </div>
      ) : (
        <form action={enableAction} className="mt-4">
          <button type="submit" className={`${btnSecondary} px-3 py-2! text-sm`}>
            <BusyLabel>Enable calendar feed</BusyLabel>
          </button>
          {enableState.error && (
            <p role="alert" className={`${alertError} mt-2 text-sm`}>
              {enableState.error}
            </p>
          )}
          {enableState.ok && (
            <p role="status" className={`${alertOk} mt-2 text-sm`}>
              {enableState.ok}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
