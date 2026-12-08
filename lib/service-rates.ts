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

// service_rates.inclusions is a jsonb array of strings written by the rate
// form. Anything malformed degrades to "no inclusions" rather than throwing.
export function rateInclusions(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 30)
}

// Line description used when a rate card entry is dropped into an invoice or
// quotation — name (+ per-unit suffix) plus the package's inclusions, so the
// client sees the scope alongside the price.
export function describeRateLine(
  rate: { name: string; unit: string; inclusions?: unknown },
  quantity = 1,
): string {
  const unit = normalizeRateUnit(rate.unit)
  const base =
    quantity > 1
      ? `${rate.name} — ${quantity} extra ${unit === 'unit' ? 'units' : `${unit}s`}`
      : unit === 'unit'
        ? rate.name
        : `${rate.name} (per ${unit})`
  const inclusions = rateInclusions(rate.inclusions)
  if (inclusions.length === 0) return base
  const description = `${base} — includes: ${inclusions.join(', ')}`
  return description.length > 400 ? `${description.slice(0, 397)}…` : description
}

// Parses the `inclusions` form field — a JSON array of strings posted by the
// inclusion editors. Anything malformed degrades to an empty list.
export function parseInclusionsField(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    return rateInclusions(JSON.parse(raw))
  } catch {
    return []
  }
}

// Merges a rate card entry's inclusions into a project's list — rate items
// first, then anything the user already typed, deduped case-insensitively.
export function mergeInclusions(existing: string[], incoming: unknown): string[] {
  const merged = rateInclusions(incoming)
  const seen = new Set(merged.map((item) => item.toLowerCase()))
  for (const item of rateInclusions(existing)) {
    const key = item.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(item)
    }
  }
  return merged.slice(0, 30)
}

// The per-extra-revision price a rate card entry declares, if any. Null means
// "no override" — callers fall back to a 'revision'-unit rate price.
export function extraRevisionUnitRate(rate: { extra_revision_rate?: unknown }): number | null {
  const n = typeof rate.extra_revision_rate === 'number' ? rate.extra_revision_rate : Number(rate.extra_revision_rate)
  return Number.isFinite(n) && n > 0 ? n : null
}
