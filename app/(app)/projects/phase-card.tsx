'use client'

import { useState, type ReactNode } from 'react'
import { card, focus } from '@/lib/ui'

export function PhaseCard({
  title,
  count,
  actions,
  defaultOpen = true,
  children,
}: {
  title: ReactNode
  count: number
  actions: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className={`${card} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? 'Collapse phase' : 'Expand phase'}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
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
              className={`transition-transform duration-200 ${open ? '' : '-rotate-90'}`}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
            {title}
            <span className="font-normal text-ink-3">({count})</span>
          </h3>
        </div>
        <span className="flex items-center gap-1.5">{actions}</span>
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
        aria-hidden={!open}
      >
        <div className="overflow-hidden" inert={!open || undefined}>
          {children}
        </div>
      </div>
    </div>
  )
}
