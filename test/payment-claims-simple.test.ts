import { test, expect } from 'bun:test'
import { claimError } from '../lib/payment-methods'

// The codes are the ones raised by the RPCs in
// supabase/migrations/20261203120000_claim_review.sql. If a raise changes its
// errcode, this test is the thing that should break.
test('a second review is reported as already reviewed', () => {
  expect(claimError({ code: 'P0001' })).toBe('That payment was already reviewed.')
})

test('a missing claim is reported as not found', () => {
  expect(claimError({ code: 'P0002' })).toBe('That payment could not be found.')
})

test('a void invoice is refused with its own message', () => {
  expect(claimError({ code: 'P0003' })).toBe('You cannot record a payment against a void invoice.')
})

test('an expired session is reported as an auth problem', () => {
  expect(claimError({ code: '28000' })).toBe('Your session expired — sign in again.')
})

test('a duplicate submission is reported as already submitted', () => {
  expect(claimError({ code: '23505' })).toBe("That payment was already submitted — we'll review it.")
})

test('unknown failures never leak Postgres wording', () => {
  expect(claimError({ code: 'XX000', message: 'relation "secret" does not exist' })).toBe(
    'Something went wrong — please try again.',
  )
})
