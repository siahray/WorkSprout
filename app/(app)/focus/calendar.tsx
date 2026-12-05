import Link from 'next/link'
import { card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'

// One day in the grid. `href` links to that day's list; `status` drives the
// to-do achievement dot and `hasCalls` adds the mango call marker.
export type CalendarCell = {
  day: number
  iso: string
  href: string
  status: 'none' | 'partial' | 'won'
  hasCalls: boolean
  isToday: boolean
  isSelected: boolean
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

export function Calendar({
  label,
  prevHref,
  nextHref,
  cells,
}: {
  label: string
  prevHref: string
  nextHref: string
  cells: (CalendarCell | null)[]
}) {
  return (
    <section className={`${card} p-5`}>
      <div className="flex items-center justify-between">
        <Link
          href={prevHref}
          aria-label="Previous month"
          className={`flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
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
        <h2 className={`${display.className} text-center text-base font-bold tracking-tight`}>{label}</h2>
        <Link
          href={nextHref}
          aria-label="Next month"
          className={`flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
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
              </span>
            </Link>
          ) : (
            <span key={`empty-${i}`} />
          ),
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-ink-3">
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
          <span className="h-2 w-2 rounded-full bg-sprout-wash ring-1 ring-sprout/50" aria-hidden="true" />
          Today
        </span>
      </div>
    </section>
  )
}
