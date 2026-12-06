// Pure helpers behind the client portal: calendar month math, calendar events,
// and phase delivery dates. Kept out of `lib/client-portal.ts` because that
// module imports `node:crypto` and must never reach a client bundle.

import { callManilaDate } from '@/lib/call'
import type { PortalCall, PortalInvoice } from '@/lib/client-portal'

const MONTH_RE = /^(\d{4})-(\d{2})$/

export type PortalCalendarEvent =
  | { date: string; kind: 'call'; call: PortalCall }
  | { date: string; kind: 'invoice'; invoice: PortalInvoice }

/** Upcoming calls plus unpaid invoice due dates, ordered by day. */
export function portalCalendarEvents(
  calls: PortalCall[],
  invoices: PortalInvoice[],
): PortalCalendarEvent[] {
  const events: PortalCalendarEvent[] = []
  for (const call of calls) {
    const date = callManilaDate(call.scheduledAt)
    if (date) events.push({ date, kind: 'call', call })
  }
  for (const invoice of invoices) {
    if (!invoice.dueDate || invoice.balance <= 0 || invoice.status === 'void') continue
    events.push({ date: invoice.dueDate, kind: 'invoice', invoice })
  }
  // Array.prototype.sort is stable, so calls stay ahead of invoices on a shared day.
  return events.sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * A phase is delivered when its last deliverable is due, so the latest due date
 * among its tasks is the Phase Delivery Date. Undated tasks don't move it.
 */
export function lastDeliverableDue(tasks: { dueDate: string | null }[]): string | null {
  let last: string | null = null
  for (const task of tasks) {
    if (task.dueDate && (!last || task.dueDate > last)) last = task.dueDate
  }
  return last
}

function parts(month: string): [number, number] {
  const match = MONTH_RE.exec(month)
  if (!match) return [1970, 1]
  return [Number(match[1]), Number(match[2])]
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = parts(month)
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`
}

export function daysInMonth(month: string): number {
  const [y, m] = parts(month)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Sunday-first month grid; empty cells before day 1 are `null`. */
export function buildMonthCells(month: string): (string | null)[] {
  const [y, m] = parts(month)
  const cells: (string | null)[] = []
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  for (let i = 0; i < lead; i += 1) cells.push(null)
  for (let d = 1; d <= daysInMonth(month); d += 1) cells.push(`${month}-${pad(d)}`)
  return cells
}

export function monthLabel(month: string): string {
  const [y, m] = parts(month)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
