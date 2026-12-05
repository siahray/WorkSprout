import { expect, test } from 'bun:test'
import { callJoinUrl } from '../lib/call'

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
