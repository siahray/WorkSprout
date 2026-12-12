import { test, expect } from 'bun:test'
import {
  daysBetween,
  manilaToday,
  overdueStep,
  OVERDUE_STEPS,
} from '../lib/jobs/overdue-invoices'
import { callReminderKinds } from '../lib/jobs/call-reminders'
import { manilaDayBounds, manilaHour } from '../lib/jobs/daily-brief'
import { bumpReady } from '../lib/jobs/payment-bump'

test('overdueStep returns null before the first rung', () => {
  expect(overdueStep(0)).toBeNull()
  expect(overdueStep(2)).toBeNull()
})

test('overdueStep climbs the ladder and holds at the top', () => {
  expect(overdueStep(3)).toBe(3)
  expect(overdueStep(6)).toBe(3)
  expect(overdueStep(7)).toBe(7)
  expect(overdueStep(13)).toBe(7)
  expect(overdueStep(14)).toBe(14)
  expect(overdueStep(60)).toBe(14)
})

test('overdue steps are ascending', () => {
  expect([...OVERDUE_STEPS]).toEqual([...OVERDUE_STEPS].sort((a, b) => a - b))
})

test('daysBetween counts whole Manila days', () => {
  expect(daysBetween('2026-12-01', '2026-12-04')).toBe(3)
  expect(daysBetween('2026-12-04', '2026-12-01')).toBe(-3)
  expect(daysBetween('not-a-date', '2026-12-04')).toBe(0)
})

test('manilaToday is the UTC date shifted by 8 hours', () => {
  // 2026-12-03T20:00Z is already Dec 4 in Manila.
  expect(manilaToday(new Date('2026-12-03T20:00:00Z'))).toBe('2026-12-04')
  expect(manilaToday(new Date('2026-12-03T10:00:00Z'))).toBe('2026-12-03')
})

const NOW = new Date('2026-12-10T04:00:00Z') // noon Manila

test('callReminderKinds fires both windows for a call booked days ahead', () => {
  const scheduledAt = new Date(NOW.getTime() + 30 * 60 * 60 * 1000) // 30h away: inside 3-day window
  expect(callReminderKinds({ scheduledAt, createdAt: '2026-12-01T00:00:00Z', now: NOW })).toEqual(['d3'])

  const in20h = new Date(NOW.getTime() + 20 * 60 * 60 * 1000)
  expect(callReminderKinds({ scheduledAt: in20h, createdAt: '2026-12-01T00:00:00Z', now: NOW })).toEqual(['d3', 'h24'])

  const in45m = new Date(NOW.getTime() + 45 * 60 * 1000)
  expect(callReminderKinds({ scheduledAt: in45m, createdAt: '2026-12-01T00:00:00Z', now: NOW })).toEqual([
    'd3',
    'h24',
    'h1',
  ])
})

test('callReminderKinds skips the 24h reminder for last-minute bookings', () => {
  const scheduledAt = new Date(NOW.getTime() + 20 * 60 * 60 * 1000)
  const createdAt = new Date(NOW.getTime() - 2 * 60 * 60 * 1000) // booked 2h ago, call in 20h
  expect(callReminderKinds({ scheduledAt, createdAt, now: NOW })).toEqual([])
})

test('callReminderKinds ignores past calls', () => {
  const scheduledAt = new Date(NOW.getTime() - 60 * 1000)
  expect(callReminderKinds({ scheduledAt, createdAt: '2026-12-01T00:00:00Z', now: NOW })).toEqual([])
})

test('manilaHour reads the Manila clock', () => {
  // 2026-12-03T23:30Z is 07:30 Manila on Dec 4.
  expect(manilaHour(new Date('2026-12-03T23:30:00Z'))).toBe(7)
  expect(manilaHour(new Date('2026-12-03T15:00:00Z'))).toBe(23)
})

test('manilaDayBounds brackets one Manila day in UTC', () => {
  const { start, end } = manilaDayBounds('2026-12-04')
  expect(start).toBe('2026-12-03T16:00:00.000Z')
  expect(end).toBe('2026-12-04T16:00:00.000Z')
})

const DAY = 24 * 60 * 60 * 1000
const SENT = Date.parse('2026-12-01T00:00:00Z')

test('bumpReady waits until the configured days have passed', () => {
  const base = { sentAt: SENT, dueDate: '2026-12-20', today: '2026-12-10', days: 3 }
  expect(bumpReady({ ...base, now: SENT + 2 * DAY })).toBe(false)
  expect(bumpReady({ ...base, now: SENT + 3 * DAY })).toBe(true)
})

test('bumpReady skips invoices with no sent date', () => {
  expect(bumpReady({ sentAt: null, dueDate: null, today: '2026-12-10', days: 1, now: Date.now() })).toBe(false)
})

test('bumpReady leaves overdue invoices to the overdue ladder', () => {
  const now = SENT + 10 * DAY
  expect(bumpReady({ sentAt: SENT, dueDate: '2026-12-09', today: '2026-12-10', days: 1, now })).toBe(false)
  expect(bumpReady({ sentAt: SENT, dueDate: '2026-12-10', today: '2026-12-10', days: 1, now })).toBe(true)
})
