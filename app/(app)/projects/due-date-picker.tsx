'use client'

import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { focus as focusRing, input } from '@/lib/ui'
import { formatDueTime, type DeadlineState } from '@/lib/due'

// Wraps interactive content inside a <summary>: canceling the click keeps the
// parent <details> from toggling when the user interacts with the child.
export function ClickGuard({ children }: { children: ReactNode }) {
  return <span onClick={(event) => event.preventDefault()}>{children}</span>
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

// "2026-03-05" -> "Mar 5". Parsed from the ISO string (not Date) so server and
// client render identically — no hydration drift.
function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${MONTH_SHORT[m - 1] ?? ''} ${d}`
}

// Collapsed by default: a labeled button ("Due date", or the set date). Clicking
// it swaps in the native date input (and opens the picker where supported); the
// editor closes on blur, Escape, or after a value is picked.
export function DueDatePicker({
  id,
  dueDate,
  onPick,
  label,
  overdue = false,
}: {
  id: string
  dueDate: string | null
  onPick: (id: string, value: string | null) => Promise<void>
  label: string
  overdue?: boolean
}) {
  const [pending, startTransition] = useTransition()
  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    try {
      inputRef.current?.showPicker()
    } catch {
      // showPicker needs a user gesture and isn't supported everywhere —
      // focusing the input is enough.
    }
  }, [editing])

  function save(value: string | null) {
    startTransition(async () => {
      await onPick(id, value)
      setEditing(false)
    })
  }

  if (!editing) {
    return (
      <button
        type="button"
        disabled={pending}
        aria-label={label}
        title={label}
        onClick={() => setEditing(true)}
        className={`inline-flex h-6 items-center gap-1 rounded-chip px-1.5 text-xs transition-colors hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-60 ${
          overdue ? 'font-medium text-danger' : dueDate ? 'text-sprout-deep' : 'text-ink-4 hover:text-ink'
        } ${focusRing}`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
        <span>{dueDate ? shortDate(dueDate) : 'Due date'}</span>
      </button>
    )
  }

  return (
    <span className="inline-flex items-center gap-1">
      <input
        ref={inputRef}
        key={dueDate ?? 'none'}
        type="date"
        defaultValue={dueDate ?? ''}
        disabled={pending}
        aria-label={label}
        onChange={(event) => save(event.target.value || null)}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setEditing(false)
        }}
        className={`${input} h-7 w-auto px-1.5 py-0 text-xs`}
      />
      {dueDate && (
        <button
          type="button"
          disabled={pending}
          aria-label={`Clear ${label}`}
          title="Clear date"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => save(null)}
          className={`inline-flex h-5 w-5 items-center justify-center rounded-chip text-ink-4 transition-colors hover:bg-ink/5 hover:text-danger ${focusRing}`}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </span>
  )
}

// Optional time-of-day for a task's due date. Collapsed like DueDatePicker, so
// a row only shows the time once the user sets one.
export function DueTimePicker({
  id,
  dueTime,
  onPick,
  label,
  urgency = 'open',
}: {
  id: string
  dueTime: string | null
  onPick: (id: string, value: string | null) => Promise<void>
  label: string
  urgency?: Extract<DeadlineState, 'open' | 'soon' | 'overdue'>
}) {
  const [pending, startTransition] = useTransition()
  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    try {
      inputRef.current?.showPicker()
    } catch {
      // showPicker needs a user gesture and isn't supported everywhere.
    }
  }, [editing])

  function save(value: string | null) {
    startTransition(async () => {
      await onPick(id, value)
      setEditing(false)
    })
  }

  if (!editing) {
    const shown = formatDueTime(dueTime)
    return (
      <button
        type="button"
        disabled={pending}
        aria-label={label}
        title={label}
        onClick={() => setEditing(true)}
        className={`inline-flex h-6 items-center gap-1 rounded-chip px-1.5 text-xs transition-colors hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-60 ${
          urgency === 'overdue' ? 'font-medium text-danger' : urgency === 'soon' ? 'font-medium text-mango-deep' : shown ? 'text-sprout-deep' : 'text-ink-4 hover:text-ink'
        } ${focusRing}`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <span>{shown ?? 'Time'}</span>
      </button>
    )
  }

  return (
    <span className="inline-flex items-center gap-1">
      <input
        ref={inputRef}
        key={dueTime ?? 'none'}
        type="time"
        defaultValue={dueTime?.slice(0, 5) ?? ''}
        disabled={pending}
        aria-label={label}
        onChange={(event) => save(event.target.value || null)}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setEditing(false)
        }}
        className={`${input} h-7 w-auto px-1.5 py-0 text-xs`}
      />
      {dueTime && (
        <button
          type="button"
          disabled={pending}
          aria-label={`Clear ${label}`}
          title="Clear time"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => save(null)}
          className={`inline-flex h-5 w-5 items-center justify-center rounded-chip text-ink-4 transition-colors hover:bg-ink/5 hover:text-danger ${focusRing}`}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </span>
  )
}
