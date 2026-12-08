import { expect, test } from 'bun:test'
import { callJoinUrl } from '../lib/call'
import { callReminderKinds } from '../lib/jobs/call-reminders'

test('callJoinUrl accepts http/https URLs and bare meeting domains', () => {
  expect(callJoinUrl('https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij')
  expect(callJoinUrl('http://zoom.us/j/123')).toBe('http://zoom.us/j/123')
  expect(callJoinUrl('meet.com')).toBe('https://meet.com/')
  expect(callJoinUrl('  meet.google.com/xyz  ')).toBe('https://meet.google.com/xyz')
})

test('callJoinUrl rejects physical addresses and unsafe schemes', () => {
  expect(callJoinUrl('Coffee shop, Makati')).toBeNull()
  expect(callJoinUrl('Room 402')).toBeNull()
  expect(callJoinUrl('javascript:alert(1)')).toBeNull()
  expect(callJoinUrl('')).toBeNull()
  expect(callJoinUrl(null)).toBeNull()
})

test('callReminderKinds includes a 3-day lead for calls booked ahead', () => {
  const now = new Date('2026-12-08T00:00:00Z')
  expect(
    callReminderKinds({
      scheduledAt: '2026-12-11T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      now,
    }),
  ).toEqual(['d3'])
  // Booked for 3 days away but created recently: no back-filled 3-day ping.
  expect(
    callReminderKinds({
      scheduledAt: '2026-12-11T00:00:00Z',
      createdAt: '2026-12-09T00:00:00Z',
      now,
    }),
  ).toEqual([])
})
