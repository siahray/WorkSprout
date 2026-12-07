// Currencies WorkSprout can invoice and report in. ISO 4217 codes; the list is
// deliberately freelance-market focused rather than exhaustive — anything not
// here is rejected at the form boundary.
export const CURRENCIES = [
  'PHP',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'SGD',
  'AUD',
  'CAD',
  'CHF',
  'HKD',
  'CNY',
  'KRW',
  'INR',
  'AED',
  'SAR',
  'NZD',
  'THB',
  'MYR',
  'IDR',
  'VND',
] as const

export type Currency = (typeof CURRENCIES)[number]

const CURRENCY_SET = new Set<string>(CURRENCIES)

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && CURRENCY_SET.has(value.toUpperCase())
}

export function normalizeCurrency(value: unknown, fallback: Currency = 'PHP'): Currency {
  return isCurrency(value) ? (value.toUpperCase() as Currency) : fallback
}
