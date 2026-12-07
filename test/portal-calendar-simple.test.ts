import { describe, expect, test } from 'bun:test'
import {
  buildMonthCells,
  daysInMonth,
  lastDeliverableDue,
  monthLabel,
  portalCalendarEvents,
  shiftMonth,
} from '../lib/portal-calendar'
import type { PortalCall, PortalInvoice } from '../lib/client-portal'

const call = (scheduledAt: string): PortalCall => ({
  title: 'Kickoff',
  scheduledAt,
  durationMinutes: 30,
  location: null,
})

const invoice = (dueDate: string | null, balance: number, status = 'sent'): PortalInvoice => ({
  number: 'INV-001',
  status,
  issueDate: '2026-12-01',
  dueDate,
  total: 1000,
  balance,
  currency: 'PHP',
  publicToken: 'token',
})

describe('month helpers', () => {
  test('daysInMonth handles leap years', () => {
    expect(daysInMonth('2026-02')).toBe(28)
    expect(daysInMonth('2024-02')).toBe(29)
    expect(daysInMonth('2026-12')).toBe(31)
  })

  test('shiftMonth crosses year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-06', 7)).toBe('2027-01')
  })

  test('buildMonthCells pads before the first weekday', () => {
    const cells = buildMonthCells('2026-12') // 1 Dec 2026 is a Tuesday
    expect(cells.slice(0, 3)).toEqual([null, null, '2026-12-01'])
    expect(cells).toHaveLength(2 + 31)
    expect(cells[cells.length - 1]).toBe('2026-12-31')
  })

  test('monthLabel is a stable month + year', () => {
    expect(monthLabel('2026-12')).toBe('December 2026')
  })
})

describe('portalCalendarEvents', () => {
  test('groups calls by their Manila day after UTC conversion', () => {
    // 16:30Z is 00:30 the next day in Manila.
    const events = portalCalendarEvents([call('2026-12-05T16:30:00Z')], [])
    expect(events).toHaveLength(1)
    expect(events[0].date).toBe('2026-12-06')
  })

  test('keeps unpaid invoices and drops paid, void, undated ones', () => {
    const events = portalCalendarEvents(
      [],
      [
        invoice('2026-12-10', 500),
        invoice('2026-12-11', 0), // paid
        invoice('2026-12-12', 500, 'void'),
        invoice(null, 500),
      ],
    )
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ date: '2026-12-10', kind: 'invoice' })
  })

  test('orders by day and keeps calls ahead of invoices on a shared day', () => {
    const events = portalCalendarEvents(
      [call('2026-12-10T01:00:00Z')],
      [invoice('2026-12-10', 500), invoice('2026-12-09', 500)],
    )
    expect(events.map((event) => `${event.date}:${event.kind}`)).toEqual([
      '2026-12-09:invoice',
      '2026-12-10:call',
      '2026-12-10:invoice',
    ])
  })
})

describe('lastDeliverableDue', () => {
  test('takes the latest dated task and ignores undated ones', () => {
    expect(
      lastDeliverableDue([
        { dueDate: '2026-12-04' },
        { dueDate: null },
        { dueDate: '2026-12-18' },
        { dueDate: '2026-12-11' },
      ]),
    ).toBe('2026-12-18')
  })

  test('is null when nothing is dated', () => {
    expect(lastDeliverableDue([])).toBeNull()
    expect(lastDeliverableDue([{ dueDate: null }])).toBeNull()
  })
})
