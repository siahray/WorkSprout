'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'

export type CalendarTodoItem = {
  id: string
  title: string
  done: boolean
  overdue: boolean
}

export type CalendarCallItem = {
  id: string
  title: string
  timeLabel: string
}

export type CalendarDeliverableItem = {
  id: string
  title: string
  done: boolean
  overdue: boolean
}

export type CalendarCell = {
  day: number
  monthShort: string
  iso: string
  href: string
  isCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
  todos: CalendarTodoItem[]
  calls: CalendarCallItem[]
  deliverables: CalendarDeliverableItem[]
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

function formatWeekRange(start: CalendarCell, end: CalendarCell): string {
  const startYear = start.iso.slice(0, 4)
  const endYear = end.iso.slice(0, 4)
  if (start.monthShort === end.monthShort) {
    return `${start.monthShort} ${start.day} – ${end.day}, ${endYear}`
  }
  if (startYear === endYear) {
    return `${start.monthShort} ${start.day} – ${end.monthShort} ${end.day}, ${endYear}`
  }
  return `${start.monthShort} ${start.day}, ${startYear} – ${end.monthShort} ${end.day}, ${endYear}`
}

export function Calendar({
  label,
  prevHref,
  nextHref,
  todayHref,
  selectedDayIso,
  actions,
  cells,
}: {
  label: string
  prevHref: string
  nextHref: string
  todayHref?: string
  selectedDayIso: string
  actions?: ReactNode
  cells: CalendarCell[]
}) {
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')

  // Split flat cells into 7-day Sunday-Saturday weeks.
  const weeks: CalendarCell[][] = []
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7))
  }

  const activeWeekIndex = Math.max(
    0,
    weeks.findIndex((w) => w.some((c) => c.iso === selectedDayIso)),
  )
  const activeWeek = weeks[activeWeekIndex] ?? weeks[0] ?? []

  const visibleCells = viewMode === 'week' ? activeWeek : cells

  const weekPrevIso = activeWeek[0] ? addDaysIso(activeWeek[0].iso, -7) : null
  const weekNextIso = activeWeek[0] ? addDaysIso(activeWeek[0].iso, 7) : null

  const effectivePrevHref =
    viewMode === 'week' && weekPrevIso
      ? `/focus?month=${weekPrevIso.slice(0, 7)}&day=${weekPrevIso}`
      : prevHref
  const effectiveNextHref =
    viewMode === 'week' && weekNextIso
      ? `/focus?month=${weekNextIso.slice(0, 7)}&day=${weekNextIso}`
      : nextHref

  const headerTitle =
    viewMode === 'week' && activeWeek.length === 7
      ? formatWeekRange(activeWeek[0], activeWeek[6])
      : label

  return (
    <section className={`${card} overflow-hidden`}>
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-1.5">
          <Link
            href={effectivePrevHref}
            aria-label={viewMode === 'week' ? 'Previous week' : 'Previous month'}
            className={`flex h-8 w-8 items-center justify-center rounded-control border border-line bg-panel text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <Link
            href={effectiveNextHref}
            aria-label={viewMode === 'week' ? 'Next week' : 'Next month'}
            className={`flex h-8 w-8 items-center justify-center rounded-control border border-line bg-panel text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
          {todayHref && (
            <Link
              href={todayHref}
              className={`ml-1 rounded-control bg-sprout-wash px-2.5 py-1.5 text-xs font-semibold text-sprout-deep transition-colors hover:bg-sprout/20 ${focus}`}
            >
              Today
            </Link>
          )}
        </div>

        <h2 className={`${display.className} text-center text-base font-bold tracking-tight text-ink sm:text-lg`}>
          {headerTitle}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Calendar view"
            className="inline-flex rounded-control border border-line bg-canvas p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('week')}
              aria-pressed={viewMode === 'week'}
              className={`rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
                viewMode === 'week' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
              }`}
            >
              Week
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              aria-pressed={viewMode === 'month'}
              className={`rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
                viewMode === 'month' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
              }`}
            >
              Month
            </button>
          </div>
          {actions}
        </div>
      </div>

      {/* 7-column calendar grid */}
      <div className="overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="grid grid-cols-7 border-b border-line bg-canvas/70 text-center text-xs font-semibold text-ink-3">
            {WEEKDAYS.map((w) => (
              <div key={w} className="border-r border-line py-2 last:border-r-0">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {visibleCells.map((cell) => {
              const totalCount =
                cell.todos.length + cell.calls.length + cell.deliverables.length

              type Entry =
                | { key: string; bar: string; title: string; meta?: string; done?: boolean }
              const entries: Entry[] = [
                ...cell.calls.map((c) => ({
                  key: `call:${c.id}`,
                  bar: 'bg-mango',
                  title: c.title,
                  meta: c.timeLabel || 'Call',
                })),
                ...cell.deliverables.map((d) => ({
                  key: `deliv:${d.id}`,
                  bar: d.overdue ? 'bg-danger' : d.done ? 'bg-sprout' : 'bg-ink',
                  title: d.title,
                  done: d.done,
                })),
                ...cell.todos.map((t) => ({
                  key: `todo:${t.id}`,
                  bar: t.overdue ? 'bg-danger' : t.done ? 'bg-sprout' : 'bg-sprout/50',
                  title: t.title,
                  done: t.done,
                })),
              ]

              const maxItems = viewMode === 'week' ? entries.length : 3
              const shown = entries.slice(0, maxItems)
              const overflow = entries.length - shown.length

              return (
                <Link
                  key={cell.iso}
                  href={cell.href}
                  aria-label={cell.iso}
                  aria-current={cell.isSelected ? 'date' : undefined}
                  className={`group flex flex-col border-r border-b border-line p-2 transition-colors last:border-r-0 ${focus} ${
                    viewMode === 'week' ? 'min-h-[320px]' : 'min-h-[124px]'
                  } ${
                    cell.isSelected
                      ? 'bg-sprout-wash/55 ring-2 ring-inset ring-ink/30'
                      : cell.isToday
                        ? 'bg-sprout-wash/30 hover:bg-sprout-wash/50'
                        : cell.isCurrentMonth
                          ? 'bg-panel hover:bg-canvas/60'
                          : 'bg-canvas/50 text-ink-3 hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                        cell.isSelected
                          ? 'bg-ink text-white'
                          : cell.isToday
                            ? 'bg-sprout text-white'
                            : cell.isCurrentMonth
                              ? 'text-ink'
                              : 'text-ink-3'
                      }`}
                    >
                      {cell.day === 1 || !cell.isCurrentMonth ? `${cell.monthShort} ${cell.day}` : cell.day}
                    </span>
                    {totalCount > 0 && (
                      <span className="text-[11px] font-medium tabular-nums text-ink-3">
                        {totalCount} {totalCount === 1 ? 'item' : 'items'}
                      </span>
                    )}
                  </div>

                  {shown.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {shown.map((item) => (
                        <div
                          key={item.key}
                          className="rounded-chip border border-line bg-panel px-2 py-1 shadow-2xs"
                        >
                          <div className={`mb-1 h-1 w-7 rounded-full ${item.bar}`} aria-hidden="true" />
                          <p
                            className={`truncate text-xs font-medium leading-snug ${
                              item.done ? 'text-ink-3 line-through' : 'text-ink'
                            }`}
                          >
                            {item.title}
                          </p>
                          {item.meta && (
                            <p className="mt-0.5 truncate text-[10px] font-medium text-ink-3">
                              {item.meta}
                            </p>
                          )}
                        </div>
                      ))}
                      {overflow > 0 && (
                        <p className="px-1 text-[11px] font-semibold text-ink-3">
                          +{overflow} more
                        </p>
                      )}
                    </div>
                  )}
                </Link>
              )
            })}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-canvas/40 px-4 py-2.5 text-xs text-ink-3 sm:px-5">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3.5 rounded-full bg-sprout" aria-hidden="true" />
          Done to-do
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3.5 rounded-full bg-sprout/50" aria-hidden="true" />
          To-do
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3.5 rounded-full bg-mango" aria-hidden="true" />
          Call
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3.5 rounded-full bg-ink" aria-hidden="true" />
          Deliverable
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3.5 rounded-full bg-danger" aria-hidden="true" />
          Overdue
        </span>
      </div>
    </section>
  )
}
