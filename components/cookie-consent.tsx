'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { focus } from '@/lib/ui'

const STORAGE_KEY = 'ws_cookie_notice_v1'

// Informational only: WorkSprout sets strictly necessary cookies (session +
// portal access) and nothing else, so there is nothing to opt into or out of.
// The banner exists to satisfy transparency requirements and record that the
// notice was shown — the ack lives in localStorage, not a cookie.
export function CookieConsent() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    try {
      // localStorage only exists client-side, so the check must run post-mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true)
    } catch {
      // Storage unavailable (private mode etc.) — don't nag.
    }
  }, [])

  function accept() {
    try {
      localStorage.setItem(STORAGE_KEY, 'accepted')
    } catch {
      // Non-fatal — the banner just reappears next visit.
    }
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-ink px-4 py-4 text-white shadow-overlay"
      style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm leading-relaxed text-white/85">
          We only use essential cookies to keep you signed in — no tracking or ads. See our{' '}
          <Link href="/cookies" className={`font-semibold text-mango underline-offset-2 hover:underline ${focus}`}>
            Cookie Policy
          </Link>
          .
        </p>
        <button
          type="button"
          onClick={accept}
          className="shrink-0 rounded-control bg-mango px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-mango/90"
        >
          Got it
        </button>
      </div>
    </div>
  )
}
