import { describe, expect, test } from 'bun:test'
import {
  DUE_SOON_MS,
  deadlineCountdown,
  deadlineState,
  dueAt,
  formatDueTime,
  manilaDate,
} from '../lib/due'

// 2026-12-18 14:00 Manila == 06:00 UTC.
const due = Date.parse('2026-12-18T14:00:00+08:00')
const at = (ms: number) => new Date(ms)

describe('dueAt', () => {
  test('reads a Manila wall-clock deadline', () => {
    expect(dueAt('2026-12-18', '14:00')).toBe(due)
    expect(dueAt('2026-12-18', '14:00:00')).toBe(due)
  })

  test('returns null without a usable time', () => {
    expect(dueAt('2026-12-18', null)).toBeNull()
    expect(dueAt(null, '14:00')).toBeNull()
    expect(dueAt('2026-12-18', '25:00')).toBeNull()
    expect(dueAt('nope', '14:00')).toBeNull()
  })
})

describe('deadlineState', () => {
  const soon = DUE_SOON_MS

  test('date-only rows keep the old date rule', () => {
    const now = at(Date.parse('2026-12-18T09:00:00+08:00'))
    expect(deadlineState({ dueDate: '2026-12-19', dueTime: null, now })).toBe('open')
    expect(deadlineState({ dueDate: '2026-12-17', dueTime: null, now })).toBe('overdue')
  })

  test('splits the 3-hour window around the deadline', () => {
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due - soon - 1) })).toBe('open')
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due - soon) })).toBe('soon')
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due - 1) })).toBe('soon')
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due) })).toBe('overdue-recent')
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due + soon - 1) })).toBe('overdue-recent')
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', now: at(due + soon) })).toBe('overdue')
  })

  test('done rows have no urgency', () => {
    expect(deadlineState({ dueDate: '2026-12-18', dueTime: '14:00', done: true, now: at(due) })).toBe('none')
  })
})

describe('formatDueTime', () => {
  test('formats a stored time for display', () => {
    expect(formatDueTime('14:30:00')).toMatch(/^2:30\sPM$/)
    expect(formatDueTime('09:05')).toMatch(/^9:05\sAM$/)
    expect(formatDueTime(null)).toBeNull()
    expect(formatDueTime('not-a-time')).toBeNull()
  })
})

describe('deadlineCountdown', () => {
  test('reads forward and backward from the deadline', () => {
    expect(deadlineCountdown(due, at(due - (2 * 60 + 15) * 60_000))).toBe('Due in 2h 15m')
    expect(deadlineCountdown(due, at(due + 45 * 60_000))).toBe('Overdue 45m')
  })
})

describe('manilaDate', () => {
  test('is the Manila calendar date, not UTC', () => {
    expect(manilaDate(new Date('2026-12-18T16:00:00Z'))).toBe('2026-12-19')
  })
})
