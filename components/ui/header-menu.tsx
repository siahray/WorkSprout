'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { btnSecondary, focus } from '@/lib/ui'

// Secondary page actions sit behind this disclosure so a header with many
// buttons stays one visible action plus "More". Closes on outside pointer,
// Escape, or navigation.
export function HeaderMenu({
  label = 'More',
  children,
  buttonClassName,
  ariaLabel,
}: {
  label?: ReactNode
  children: ReactNode
  buttonClassName?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
        aria-label={ariaLabel}
        className={`${buttonClassName ?? btnSecondary} ${focus}`}
      >
        {label}
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute top-full right-0 z-30 mt-1.5 flex min-w-52 flex-col gap-0.5 rounded-panel border border-line bg-panel p-1 shadow-raised [&_form]:w-full">
          {children}
        </div>
      )}
    </div>
  )
}
