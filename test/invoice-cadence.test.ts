import { describe, expect, test } from 'bun:test'
import { invoiceCadencePeriod, isInvoiceCadenceDue } from '../lib/automations/cadence'

// Manila calendar dates used below (YYYY-MM-DD):
// 2026-12-11 = Friday, 2026-12-12 = Saturday, 2026-12-31 = Thursday (month end),
// 2026-12-14 = Monday, 2027-01-31 = Sunday (month end).

describe('isInvoiceCadenceDue', () => {
  test('off is never due', () => {
    for (const d of ['2026-12-11', '2026-12-12', '2026-12-31']) {
      expect(isInvoiceCadenceDue('off', d)).toBe(false)
    }
  })

  test('daily is due every day', () => {
    expect(isInvoiceCadenceDue('daily', '2026-12-11')).toBe(true)
    expect(isInvoiceCadenceDue('daily', '2026-12-12')).toBe(true)
  })

  test('weekly is due only on Friday', () => {
    expect(isInvoiceCadenceDue('weekly', '2026-12-11')).toBe(true) // Friday
    expect(isInvoiceCadenceDue('weekly', '2026-12-12')).toBe(false) // Saturday
    expect(isInvoiceCadenceDue('weekly', '2026-12-14')).toBe(false) // Monday
  })

  test('biweekly is due on even ISO weeks only', () => {
    // 2026-12-11 is in ISO week 50 (even) → due; 2026-12-04 is week 49 (odd) → not.
    expect(isInvoiceCadenceDue('biweekly', '2026-12-11')).toBe(true)
    expect(isInvoiceCadenceDue('biweekly', '2026-12-04')).toBe(false)
    expect(isInvoiceCadenceDue('biweekly', '2026-12-12')).toBe(false) // not Friday
  })

  test('monthly is due on the last day of the month', () => {
    expect(isInvoiceCadenceDue('monthly', '2026-12-31')).toBe(true)
    expect(isInvoiceCadenceDue('monthly', '2026-12-30')).toBe(false)
    expect(isInvoiceCadenceDue('monthly', '2027-01-31')).toBe(true) // Jan has 31 days
    expect(isInvoiceCadenceDue('monthly', '2026-11-30')).toBe(true) // Nov has 30 days
  })
})

describe('invoiceCadencePeriod', () => {
  test('produces distinct, stable keys per cadence and period', () => {
    expect(invoiceCadencePeriod('daily', '2026-12-11')).toBe('daily:2026-12-11')
    expect(invoiceCadencePeriod('weekly', '2026-12-11')).toBe('weekly:2026-W50')
    expect(invoiceCadencePeriod('biweekly', '2026-12-11')).toBe('biweekly:2026-W50')
    expect(invoiceCadencePeriod('monthly', '2026-12-31')).toBe('monthly:2026-12')
  })

  test('same cadence on different days of the same period shares the key', () => {
    // Two Fridays can't share a week, but daily keys differ per day while
    // monthly keys stay stable across the whole month.
    expect(invoiceCadencePeriod('monthly', '2026-12-01')).toBe(
      invoiceCadencePeriod('monthly', '2026-12-31'),
    )
    expect(invoiceCadencePeriod('daily', '2026-12-11')).not.toBe(
      invoiceCadencePeriod('daily', '2026-12-12'),
    )
  })
})
