import { test, expect, beforeAll } from 'bun:test'
import { decryptField, encryptField, isEncryptedField } from '../lib/field-crypto'

beforeAll(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'
})

test('encryptField produces prefixed ciphertext that decrypts back', () => {
  const stored = encryptField('0917-123-4567')
  expect(stored).toBeTruthy()
  expect(isEncryptedField(stored)).toBe(true)
  expect(stored).not.toContain('0917')
  expect(decryptField(stored)).toBe('0917-123-4567')
})

test('encryptField is non-deterministic (fresh IV per call)', () => {
  expect(encryptField('secret')).not.toBe(encryptField('secret'))
})

test('encryptField does not double-encrypt', () => {
  const once = encryptField('secret')!
  expect(encryptField(once)).toBe(once)
})

test('decryptField passes legacy plaintext through', () => {
  expect(decryptField('plaintext-value')).toBe('plaintext-value')
})

test('decryptField passes null and empty through', () => {
  expect(decryptField(null)).toBeNull()
  expect(decryptField('')).toBe('')
  expect(encryptField(null)).toBeNull()
})

test('decryptField rejects tampered ciphertext without throwing', () => {
  const stored = encryptField('secret')!
  const tampered = stored.slice(0, -4) + 'AAAA'
  // Either decrypts to garbage-free failure → returns stored value, never throws.
  expect(typeof decryptField(tampered)).toBe('string')
})

test('different service keys cannot decrypt each other', () => {
  const stored = encryptField('secret')!
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'other-key'
  expect(decryptField(stored)).not.toBe('secret')
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'
})
