import { test, expect } from 'bun:test'
import { cronSecretMatches } from '../lib/cron-auth'

const secret = 's3cr3t-value'

test('accepts the exact bearer header', () => {
  expect(cronSecretMatches(`Bearer ${secret}`, secret)).toBe(true)
})

test('rejects a wrong, missing, or differently-shaped header', () => {
  expect(cronSecretMatches(null, secret)).toBe(false)
  expect(cronSecretMatches('', secret)).toBe(false)
  expect(cronSecretMatches(`Bearer ${secret}x`, secret)).toBe(false)
  expect(cronSecretMatches(secret, secret)).toBe(false)
  expect(cronSecretMatches(`bearer ${secret}`, secret)).toBe(false)
  expect(cronSecretMatches('Bearer wrong', secret)).toBe(false)
})

test('does not throw on non-ASCII input of a different length', () => {
  expect(cronSecretMatches(`Bearer ${secret}é`, secret)).toBe(false)
})
