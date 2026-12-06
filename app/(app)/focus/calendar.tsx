import type { ReactNode } from 'react'
import Link from 'next/link'
import { card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'

// One day in the grid. `href` links to that day's list; `status` drives the
// to-do achievement dot, `hasCalls` adds the mango call marker, and
// `deliverables` counts unfinished project tasks due that day.
export type CalendarCell = {
  day: number
  iso: string
  href: string
  status: 'none' | 'partial' | 'won'
  hasCalls: boolean
  deliverables: number
  hasOverdue: boolean
  isToday: boolean
  isSelected: boolean
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

export function Calendar({
  label,
  prevHref,
  nextHref,
  todayHref,
  actions,
  cells,
}: {
  label: string
  prevHref: string
  nextHref: string
  todayHref?: string
  actions?: ReactNode
  cells: (CalendarCell | null)[]
}) {
  return (
    <section className={`${card} p-5`}>
      <div className="flex items-center justify-between gap-2">
        <Link
          href={prevHref}
          aria-label="Previous month"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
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
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </Link>
        <h2 className={`${display.className} flex-1 text-center text-base font-bold tracking-tight`}>
          {label}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {todayHref && (
            <Link
              href={todayHref}
              className={`rounded-chip bg-sprout-wash px-2 py-0.5 text-xs font-semibold text-sprout-deep transition-colors hover:bg-sprout/20 ${focus}`}
            >
              Today
            </Link>
          )}
          <Link
            href={nextHref}
            aria-label="Next month"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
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
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-medium text-ink-3">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="pb-1">
            {w}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, i) =>
          cell ? (
            <Link
              key={cell.iso}
              href={cell.href}
              aria-label={cell.iso}
              aria-current={cell.isSelected ? 'date' : undefined}
              className={`group flex flex-col items-center gap-1 rounded-control py-1.5 transition-colors ${focus} ${
                cell.isSelected
                  ? 'bg-ink font-semibold text-white shadow-panel'
                  : cell.isToday
                    ? 'bg-sprout-wash font-semibold text-sprout-deep ring-1 ring-sprout/40 hover:bg-sprout/15'
                    : 'text-ink-2 hover:bg-canvas'
              }`}
            >
              <span className="text-sm leading-none tabular-nums">{cell.day}</span>
              <span className="flex h-1.5 items-center justify-center gap-1" aria-hidden="true">
                {cell.status !== 'none' && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      cell.status === 'won'
                        ? 'bg-sprout'
                        : cell.isSelected
                          ? 'bg-sprout/75'
                          : 'bg-sprout/45'
                    }`}
                  />
                )}
                {cell.hasCalls && <span className="h-1.5 w-1.5 rounded-full bg-mango" />}
                {cell.deliverables > 0 && !cell.hasOverdue && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${cell.isSelected ? 'bg-white/70' : 'bg-ink'}`}
                  />
                )}
                {cell.hasOverdue && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${cell.isSelected ? 'bg-red-400' : 'bg-danger'}`}
                  />
                )}
              </span>
            </Link>
          ) : (
            <span key={`empty-${i}`} />
          ),
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3 text-xs text-ink-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sprout" aria-hidden="true" />
            All to-dos done
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sprout/45" aria-hidden="true" />
            To-dos scheduled
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-mango" aria-hidden="true" />
            Calls
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-ink" aria-hidden="true" />
            Deliverables due
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
            Overdue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sprout-wash ring-1 ring-sprout/50" aria-hidden="true" />
            Today
          </span>
        </div>
        {actions}
      </div>
    </section>
  )
}
