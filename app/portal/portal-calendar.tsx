'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { StatusBadge } from '@/components/ui/status-badge'
import { callJoinUrl, callWhen } from '@/lib/call'
import { formatDate, money, nowDateInput } from '@/lib/format'
import { display } from '@/lib/fonts'
import {
  buildMonthCells,
  monthLabel,
  shiftMonth,
  type PortalCalendarEvent,
} from '@/lib/portal-calendar'
import { card, focus } from '@/lib/ui'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

function Dot({ tone }: { tone: string }) {
  return <span className={`h-1.5 w-1.5 rounded-full ${tone}`} aria-hidden="true" />
}

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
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
      <path d={direction === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
    </svg>
  )
}

// A read-only month view for the client portal: calls and unpaid invoice due
// dates, with the selected day's events listed beside the grid.
export function PortalCalendar({ events }: { events: PortalCalendarEvent[] }) {
  const todayIso = nowDateInput()
  const currentMonth = todayIso.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [selectedDay, setSelectedDay] = useState<string | null>(todayIso)

  const byDay = useMemo(() => {
    const map = new Map<string, PortalCalendarEvent[]>()
    for (const event of events) {
      const list = map.get(event.date) ?? []
      list.push(event)
      map.set(event.date, list)
    }
    return map
  }, [events])

  const cells = buildMonthCells(month)
  const selectedEvents = selectedDay ? (byDay.get(selectedDay) ?? []) : []

  const go = (delta: number) => {
    setMonth(shiftMonth(month, delta))
    setSelectedDay(null)
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
      <section className={`${card} p-5`}>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous month"
            className={`flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <Chevron direction="left" />
          </button>
          <div className="text-center">
            <h3 className={`${display.className} text-base font-bold tracking-tight`}>{monthLabel(month)}</h3>
            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => {
                  setMonth(currentMonth)
                  setSelectedDay(todayIso)
                }}
                className="text-xs font-medium text-sprout-deep hover:underline"
              >
                Today
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next month"
            className={`flex h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <Chevron direction="right" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-medium text-ink-3">
          {WEEKDAYS.map((w, i) => (
            <span key={i} className="pb-1">
              {w}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((iso, i) => {
            if (!iso) return <span key={`empty-${i}`} />
            const dayEvents = byDay.get(iso) ?? []
            const hasCall = dayEvents.some((event) => event.kind === 'call')
            const invoices = dayEvents.filter((event) => event.kind === 'invoice')
            const overdue = invoices.some((event) => event.date < todayIso)
            const selected = iso === selectedDay

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDay(iso)}
                aria-label={`${iso}${hasCall ? ' — call scheduled' : ''}${
                  invoices.length > 0
                    ? ` — ${invoices.length} invoice${invoices.length === 1 ? '' : 's'} due`
                    : ''
                }`}
                aria-current={selected ? 'date' : undefined}
                className={`group flex flex-col items-center gap-1 rounded-control py-1.5 transition-colors ${focus} ${
                  selected
                    ? 'bg-ink font-semibold text-white shadow-panel'
                    : iso === todayIso
                      ? 'bg-sprout-wash font-semibold text-sprout-deep ring-1 ring-sprout/40 hover:bg-sprout/15'
                      : 'text-ink-2 hover:bg-canvas'
                }`}
              >
                <span className="text-sm leading-none tabular-nums">{Number(iso.slice(8))}</span>
                <span className="flex h-1.5 items-center justify-center gap-1">
                  {hasCall && <Dot tone="bg-mango" />}
                  {invoices.length > 0 && (
                    <Dot tone={overdue ? 'bg-danger' : 'bg-sprout'} />
                  )}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-mango" aria-hidden="true" />
            Calls
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sprout" aria-hidden="true" />
            Invoice due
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
      </section>

      <section className={`${card} self-start p-5`}>
        <h3 className={`${display.className} text-base font-bold tracking-tight`}>
          {selectedDay ? formatDate(selectedDay) : 'Select a day'}
        </h3>
        {selectedEvents.length === 0 ? (
          <p className="mt-2 text-sm text-ink-3">Nothing scheduled for this day.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {selectedEvents.map((event, i) =>
              event.kind === 'call' ? (
                <li key={`call-${i}`} className="rounded-control border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold">{event.call.title}</p>
                    <span className="shrink-0 rounded-full bg-mango-wash px-2 py-0.5 text-meta font-semibold text-mango-deep">
                      Call
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    {callWhen(event.call.scheduledAt, event.call.durationMinutes)}
                  </p>
                  {callJoinUrl(event.call.location) && (
                    <a
                      href={callJoinUrl(event.call.location)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sprout-deep underline-offset-2 hover:underline ${focus}`}
                    >
                      Join call <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </li>
              ) : (
                <li key={`invoice-${i}`} className="rounded-control border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/i/${event.invoice.publicToken}`}
                      className={`text-sm font-semibold text-sprout-deep hover:underline ${focus}`}
                    >
                      Invoice {event.invoice.number}
                    </Link>
                    <StatusBadge status={event.invoice.status} />
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    Due {formatDate(event.invoice.dueDate)} · {money(event.invoice.balance, event.invoice.currency)} remaining
                  </p>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  )
}
