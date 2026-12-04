import { test, expect } from 'bun:test'
import { createHmac } from 'node:crypto'
import {
  formatWebhookEvent,
  isPrivateIp,
  nextAttemptDelaySeconds,
  parseWebhookEventFilter,
  signWebhookPayload,
  validateWebhookUrl,
  WEBHOOK_EVENT_GROUPS,
  WEBHOOK_MAX_ATTEMPTS,
} from '../lib/webhooks'
import { rateLimit, API_RATE_LIMIT } from '../lib/api-rate-limit'

// --- Signing ------------------------------------------------------------------

test('signWebhookPayload produces a sha256 HMAC a receiver can recompute', () => {
  const body = JSON.stringify({ id: 1, type: 'payment.claimed', payload: { amount: 100 } })
  const signature = signWebhookPayload('whsec_test', body)
  const expected = `sha256=${createHmac('sha256', 'whsec_test').update(body).digest('hex')}`
  expect(signature).toBe(expected)
  expect(signature.startsWith('sha256=')).toBe(true)
})

// --- URL validation (SSRF guard) ----------------------------------------------

test('validateWebhookUrl accepts a normal https URL', () => {
  const result = validateWebhookUrl('https://n8n.example.com/webhook/worksprout')
  expect(result.ok).toBe(true)
})

test('validateWebhookUrl rejects non-https', () => {
  expect(validateWebhookUrl('http://example.com/hook').ok).toBe(false)
  expect(validateWebhookUrl('ftp://example.com').ok).toBe(false)
})

test('validateWebhookUrl rejects private and loopback literals', () => {
  for (const url of [
    'https://127.0.0.1/hook',
    'https://10.0.0.5/hook',
    'https://192.168.1.1/hook',
    'https://172.16.0.1/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/hook',
    'https://localhost/hook',
    'https://foo.localhost/hook',
    'https://metadata.google.internal/computeMetadata',
  ]) {
    expect(validateWebhookUrl(url).ok).toBe(false)
  }
})

test('validateWebhookUrl accepts public IPs and rejects embedded credentials', () => {
  expect(validateWebhookUrl('https://8.8.8.8/hook').ok).toBe(true)
  expect(validateWebhookUrl('https://user:pass@example.com/hook').ok).toBe(false)
  expect(validateWebhookUrl('not a url').ok).toBe(false)
})

test('isPrivateIp covers v4 ranges and v6 loopback', () => {
  expect(isPrivateIp('10.1.2.3')).toBe(true)
  expect(isPrivateIp('172.15.0.1')).toBe(false) // just outside 172.16/12
  expect(isPrivateIp('172.31.255.1')).toBe(true)
  expect(isPrivateIp('8.8.8.8')).toBe(false)
  expect(isPrivateIp('::1')).toBe(true)
  expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true)
  expect(isPrivateIp('2606:4700::1111')).toBe(false)
})

// --- Backoff ------------------------------------------------------------------

test('nextAttemptDelaySeconds backs off exponentially and caps at 1h', () => {
  expect(nextAttemptDelaySeconds(1)).toBe(60)
  expect(nextAttemptDelaySeconds(2)).toBe(120)
  expect(nextAttemptDelaySeconds(3)).toBe(240)
  expect(nextAttemptDelaySeconds(10)).toBe(3600)
  expect(nextAttemptDelaySeconds(WEBHOOK_MAX_ATTEMPTS)).toBe(3600)
})

// --- Rate limiter ---------------------------------------------------------------

test('rateLimit allows up to the limit then reports retry-after', () => {
  const key = `test-${Math.random()}`
  const t0 = 1_000_000
  for (let i = 0; i < API_RATE_LIMIT; i += 1) {
    expect(rateLimit(key, t0).ok).toBe(true)
  }
  const blocked = rateLimit(key, t0)
  expect(blocked.ok).toBe(false)
  if (!blocked.ok) expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
})

test('rateLimit resets on a new window and isolates keys', () => {
  const a = `a-${Math.random()}`
  const b = `b-${Math.random()}`
  const t0 = 2_000_000
  for (let i = 0; i < API_RATE_LIMIT; i += 1) rateLimit(a, t0)
  expect(rateLimit(a, t0).ok).toBe(false)
  expect(rateLimit(b, t0).ok).toBe(true)
  expect(rateLimit(a, t0 + 60_000).ok).toBe(true)
})

// --- Event catalog & filter parsing -------------------------------------------

test('formatWebhookEvent maps known events to plain words and falls back cleanly', () => {
  expect(formatWebhookEvent('payment.claimed')).toBe('Client submitted payment proof')
  expect(formatWebhookEvent('invoice.sent')).toBe('Invoice sent to client')
  expect(formatWebhookEvent('custom.event')).toBe('custom.event')
  expect(WEBHOOK_EVENT_GROUPS.flatMap((g) => g.events).length).toBeGreaterThanOrEqual(30)
})

test('parseWebhookEventFilter handles All events vs selected checkboxes', () => {
  expect(parseWebhookEventFilter({ allEvents: true, selected: ['invoice.sent'] })).toEqual([])
  expect(parseWebhookEventFilter({ allEvents: false, selected: [] })).toBeNull()
  expect(
    parseWebhookEventFilter({
      allEvents: false,
      selected: ['invoice.sent', 'payment.claimed', 'invoice.sent'],
    }),
  ).toEqual(['invoice.sent', 'payment.claimed'])
  expect(parseWebhookEventFilter({ allEvents: false, selected: ['not valid'] })).toBeNull()
})
