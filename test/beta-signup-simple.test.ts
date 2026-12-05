import { test, expect } from 'bun:test'
import { betaSignupError, BETA_NAME_MAX, BETA_PROFESSION_MAX, BETA_SOURCE_MAX } from '../lib/beta-signup'

const valid = { fullName: 'Ada Lovelace', email: 'ada@example.com', profession: 'Designer', source: 'beta-landing' }

test('accepts a normal signup', () => {
  expect(betaSignupError(valid)).toBeNull()
  expect(betaSignupError({ ...valid, fullName: '' })).toBeNull()
})

test('rejects a missing or malformed email', () => {
  expect(betaSignupError({ ...valid, email: '' })).toContain('valid email')
  expect(betaSignupError({ ...valid, email: 'not-an-email' })).toContain('valid email')
  expect(betaSignupError({ ...valid, email: 'a@b' })).toContain('valid email')
  expect(betaSignupError({ ...valid, email: `${'a'.repeat(250)}@b.co` })).toContain('valid email')
})

test('requires a profession', () => {
  expect(betaSignupError({ ...valid, profession: '' })).toContain('what you do')
})

test('caps the length of every anonymous field', () => {
  expect(betaSignupError({ ...valid, fullName: 'a'.repeat(BETA_NAME_MAX + 1) })).toContain('name')
  expect(betaSignupError({ ...valid, profession: 'a'.repeat(BETA_PROFESSION_MAX + 1) })).toContain('120')
  expect(betaSignupError({ ...valid, source: 'a'.repeat(BETA_SOURCE_MAX + 1) })).toContain('reload')
  expect(betaSignupError({ ...valid, source: '' })).toContain('reload')
})
