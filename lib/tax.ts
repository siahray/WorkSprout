// Charges a user applies (e.g. VAT, percentage tax, a service fee, or an
// optional late fee). Stored as a JSON array of { label, rate, kind? } on the
// profile, then snapshotted onto invoices. Late fees stay out of default
// invoice charges and are only applied to overdue invoices when chosen.

export type Tax = { label: string; rate: number; kind?: 'late_fee' }

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function normalizeEntry(entry: unknown): Tax | null {
  if (!entry || typeof entry !== 'object') return null
  const label =
    typeof (entry as { label?: unknown }).label === 'string' ? (entry as { label: string }).label.trim() : ''
  const rate = Number((entry as { rate?: unknown }).rate)
  if (!label || !Number.isFinite(rate) || rate <= 0 || rate > 100) return null
  const kind = (entry as { kind?: unknown }).kind === 'late_fee' ? ('late_fee' as const) : undefined
  return kind ? { label: label.slice(0, 60), rate: round2(rate), kind } : { label: label.slice(0, 60), rate: round2(rate) }
}

// Best-effort read of a jsonb value coming back from the database. Invalid
// entries are dropped; rates are clamped to (0, 100]. By default, late fees are
// excluded so new/on-time invoices never inherit an overdue-only fee.
export function coerceTaxes(value: unknown, options?: { includeLateFee?: boolean }): Tax[] {
  if (!Array.isArray(value)) return []
  const includeLateFee = options?.includeLateFee === true
  const out: Tax[] = []
  for (const entry of value) {
    const normalized = normalizeEntry(entry)
    if (!normalized) continue
    if (!includeLateFee && normalized.kind === 'late_fee') continue
    out.push(normalized)
    if (out.length >= 12) break
  }
  return out
}

// Reads the optional late-payment fee configured on a profile (or invoice).
export function extractLateFee(value: unknown): Tax | null {
  if (!Array.isArray(value)) return null
  for (const entry of value) {
    const normalized = normalizeEntry(entry)
    if (normalized?.kind === 'late_fee') return normalized
  }
  return null
}

// Each tax applies to the subtotal independently. Amounts are rounded per tax
// so the invoice total always matches the sum of the displayed lines.
export function taxLines(subtotal: number, taxes: Tax[]): { label: string; rate: number; amount: number }[] {
  return taxes.map((tax) => ({ ...tax, amount: round2((subtotal * tax.rate) / 100) }))
}

export function taxTotal(subtotal: number, taxes: Tax[]): number {
  return round2(taxLines(subtotal, taxes).reduce((sum, line) => sum + line.amount, 0))
}
