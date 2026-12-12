'use client'

import { useRouter } from 'next/navigation'
import { btnSecondary, focus } from '@/lib/ui'

// History-back variant of BackLink for spots with no fixed parent (public
// invoice page). Same chevron treatment, router.back() instead of a href.
export function BackButton() {
  const router = useRouter()
  return (
    <button
      type="button"
      onClick={() => router.back()}
      className={`group ${btnSecondary} px-3.5! py-2! text-sm ${focus} print:hidden`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      Back
    </button>
  )
}
