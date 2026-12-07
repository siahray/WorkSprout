// Billing units for rate-card entries — what one unit of a rate buys. The
// unit is descriptive (it lands in the invoice line text), never math.
export const RATE_UNITS = [
  'unit',
  'hour',
  'day',
  'project',
  'plan',
  'package',
  'month',
  'year',
  'page',
  'license',
  'retainer',
  'revision',
] as const

export type RateUnit = (typeof RATE_UNITS)[number]

const UNIT_SET = new Set<string>(RATE_UNITS)

export function isRateUnit(value: unknown): value is RateUnit {
  return typeof value === 'string' && UNIT_SET.has(value)
}

export function normalizeRateUnit(value: unknown, fallback: RateUnit = 'unit'): RateUnit {
  return isRateUnit(value) ? value : fallback
}
