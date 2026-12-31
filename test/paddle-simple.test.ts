import { test, expect, describe, beforeEach, afterEach } from 'bun:test'
import { createHmac } from 'node:crypto'
import { verifyPaddleSignature, subscriptionRowFromEvent } from '../lib/paddle-webhook'
import { planForPriceId, paddlePriceIdForPlan } from '../lib/paddle-config'

const SECRET = 'pdl_ntfset_test_secret'
const NOW = 1_800_000_000

function sign(body: string, ts = NOW, secret = SECRET): string {
  const h1 = createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')
  return `ts=${ts};h1=${h1}`
}

describe('verifyPaddleSignature', () => {
  const body = JSON.stringify({ event_type: 'subscription.created' })

  test('accepts a correctly signed body', () => {
    expect(
      verifyPaddleSignature({
        rawBody: body,
        signatureHeader: sign(body),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(true)
  })

  test('rejects tampered body, wrong secret, and missing header', () => {
    expect(
      verifyPaddleSignature({
        rawBody: body + ' ',
        signatureHeader: sign(body),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false)
    expect(
      verifyPaddleSignature({
        rawBody: body,
        signatureHeader: sign(body, NOW, 'other-secret'),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false)
    expect(
      verifyPaddleSignature({ rawBody: body, signatureHeader: null, secret: SECRET }),
    ).toBe(false)
  })

  test('rejects stale timestamps outside the tolerance window', () => {
    const stale = sign(body, NOW - 400)
    expect(
      verifyPaddleSignature({
        rawBody: body,
        signatureHeader: stale,
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(false)
    // Within the window it passes.
    const fresh = sign(body, NOW - 100)
    expect(
      verifyPaddleSignature({
        rawBody: body,
        signatureHeader: fresh,
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toBe(true)
  })

  test('rejects malformed headers', () => {
    for (const header of ['nonsense', 'ts=abc;h1=deadbeef', 'h1=only', 'ts=123']) {
      expect(
        verifyPaddleSignature({
          rawBody: body,
          signatureHeader: header,
          secret: SECRET,
          nowSeconds: NOW,
        }),
      ).toBe(false)
    }
  })
})

describe('planForPriceId', () => {
  const saved: Record<string, string | undefined> = {}
  const ENV_VARS = ['PADDLE_PRICE_SEEDLING', 'PADDLE_PRICE_SAPLING', 'PADDLE_PRICE_TREE']

  beforeEach(() => {
    for (const key of ENV_VARS) {
      saved[key] = process.env[key]
      process.env[key] = { PADDLE_PRICE_SEEDLING: 'pri_seed', PADDLE_PRICE_SAPLING: 'pri_sap', PADDLE_PRICE_TREE: 'pri_tree' }[key]
    }
  })

  afterEach(() => {
    for (const key of ENV_VARS) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })

  test('maps known price ids to plans', () => {
    expect(planForPriceId('pri_seed')).toBe('seedling')
    expect(planForPriceId('pri_sap')).toBe('sapling')
    expect(planForPriceId('pri_tree')).toBe('tree')
  })

  test('returns null for unknown, missing, or empty price ids', () => {
    expect(planForPriceId('pri_unknown')).toBeNull()
    expect(planForPriceId(null)).toBeNull()
    expect(planForPriceId(undefined)).toBeNull()
    expect(planForPriceId('')).toBeNull()
  })

  test('paddlePriceIdForPlan round-trips and rejects sprout', () => {
    expect(paddlePriceIdForPlan('seedling')).toBe('pri_seed')
    expect(paddlePriceIdForPlan('sprout')).toBeNull()
  })
})

describe('subscriptionRowFromEvent', () => {
  const baseData = {
    id: 'sub_01abc',
    status: 'trialing',
    customer_id: 'ctm_01xyz',
    custom_data: { user_id: '123e4567-e89b-42d3-a456-426614174000' },
    billing_cycle: { interval: 'month', frequency: 1 },
    current_billing_period: {
      starts_at: '2027-01-16T00:00:00Z',
      ends_at: '2027-01-30T00:00:00Z',
    },
    scheduled_change: null,
    items: [{ price: { id: 'pri_seed' } }],
  }

  test('maps a full subscription payload', () => {
    const row = subscriptionRowFromEvent(baseData, 'seedling')
    expect(row).not.toBeNull()
    expect(row?.user_id).toBe('123e4567-e89b-42d3-a456-426614174000')
    expect(row?.paddle_subscription_id).toBe('sub_01abc')
    expect(row?.paddle_customer_id).toBe('ctm_01xyz')
    expect(row?.plan).toBe('seedling')
    expect(row?.status).toBe('trialing')
    expect(row?.billing_interval).toBe('1 month')
    expect(row?.current_period_end).toBe('2027-01-30T00:00:00Z')
    expect(row?.cancel_at_period_end).toBe(false)
  })

  test('detects scheduled cancellation', () => {
    const row = subscriptionRowFromEvent(
      { ...baseData, scheduled_change: { action: 'cancel', effective_at: '2027-02-01T00:00:00Z' } },
      'seedling',
    )
    expect(row?.cancel_at_period_end).toBe(true)
  })

  test('rejects payloads without user mapping or ids', () => {
    expect(subscriptionRowFromEvent({ ...baseData, id: undefined }, 'seedling')).toBeNull()
    expect(
      subscriptionRowFromEvent({ ...baseData, customer_id: undefined }, 'seedling'),
    ).toBeNull()
    expect(
      subscriptionRowFromEvent({ ...baseData, custom_data: null }, 'seedling'),
    ).toBeNull()
    expect(
      subscriptionRowFromEvent(
        { ...baseData, custom_data: { user_id: 'not-a-uuid' } },
        'seedling',
      ),
    ).toBeNull()
    expect(subscriptionRowFromEvent({ ...baseData, status: undefined }, 'seedling')).toBeNull()
  })
})
