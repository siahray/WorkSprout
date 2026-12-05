import { test, expect } from 'bun:test'
import { allow, clientKey } from '../lib/abuse-limit'

test('allows up to the limit inside one window, then blocks', () => {
  const now = 1_000_000
  for (let i = 0; i < 3; i++) expect(allow('a', 3, 60_000, now)).toBe(true)
  expect(allow('a', 3, 60_000, now)).toBe(false)
})

test('the next window resets the count', () => {
  const now = 2_000_000
  for (let i = 0; i < 3; i++) allow('b', 3, 60_000, now)
  expect(allow('b', 3, 60_000, now + 60_000)).toBe(true)
})

test('keys are isolated from each other', () => {
  const now = 3_000_000
  for (let i = 0; i < 3; i++) allow('c1', 3, 60_000, now)
  expect(allow('c2', 3, 60_000, now)).toBe(true)
})

test('clientKey prefers platform headers and never trusts x-forwarded-for', () => {
  const h = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null })
  expect(clientKey(h({ 'x-vercel-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' }))).toBe('1.2.3.4')
  expect(clientKey(h({ 'x-real-ip': '5.6.7.8' }))).toBe('5.6.7.8')
  expect(clientKey(h({ 'x-forwarded-for': '9.9.9.9' }))).toBe('unknown')
  expect(clientKey(h({}))).toBe('unknown')
})
