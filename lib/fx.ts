import 'server-only'

// Live FX rates for multi-currency reporting. Rates come from Frankfurter
// (ECB reference rates, free, no key) and are cached one row per
// (Manila day, base, quote) in fx_rates so a busy day costs one upstream call
// per currency pair, shared across all users.
//
// rate semantics: units of `quote` per 1 unit of `base`.
//
// Providers are fetched WITHOUT the currency pair in the URL: each returns a
// `rates` map against a fixed pivot (EUR for Frankfurter, USD for the
// fallback) and the pair rate is derived by division. No request URL ever
// contains user-influenced data — the currencies only index into the
// response — which keeps the SSRF surface at zero.

import type { SupabaseClient } from '@supabase/supabase-js'
import { cachedJson } from '@/lib/cache'
import { manilaToday, money } from '@/lib/format'
import { logError } from '@/lib/log'
import { createAdminClient, adminClientConfigured } from '@/lib/supabase/admin'
import { normalizeCurrency, type Currency } from '@/lib/currency'

const FX_API = process.env.FX_API_URL ?? 'https://api.frankfurter.dev/v1/latest'
// Fallback provider for currencies the ECB doesn't publish (AED, SAR, VND…).
// Free, no key; base path only — the USD pivot is appended below. Used only
// when the primary source has no rate for the pair.
const FX_FALLBACK_API =
  process.env.FX_FALLBACK_API_URL ?? 'https://open.er-api.com/v6/latest'
const FETCH_TIMEOUT_MS = 6_000

// The workspace's home currency — what dashboard/report totals are shown in.
// Read on nearly every list page, and it only changes through the settings
// form (which deletes this key), so a short shared cache is safe.
export async function homeCurrency(
  supabase: SupabaseClient,
  userId: string,
): Promise<Currency> {
  return cachedJson(`currency:${userId}`, 300, async () => {
    const { data } = await supabase
      .from('profiles')
      .select('currency')
      .eq('id', userId)
      .maybeSingle()
    return normalizeCurrency(data?.currency)
  })
}

// Today's cached rate for a pair, or null when we have never fetched it.
async function cachedRate(
  supabase: SupabaseClient,
  base: Currency,
  quote: Currency,
): Promise<number | null> {
  const { data } = await supabase
    .from('fx_rates')
    .select('rate')
    .eq('day', manilaToday())
    .eq('base', base)
    .eq('quote', quote)
    .maybeSingle()
  const rate = typeof data?.rate === 'string' ? Number(data.rate) : data?.rate
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null
}

// Derive `from → to` (units of `to` per 1 `from`) from a provider's pivot
// rates: pivot→X is `rates[X]` (1 for the pivot itself), so the pair rate is
// pivot→to divided by pivot→from. Returns null when either leg is missing.
async function fetchCrossRate(
  url: string,
  pivot: string,
  from: Currency,
  to: Currency,
): Promise<number | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!res.ok) return null
  const body = (await res.json()) as { rates?: Record<string, number> }
  const rates = body.rates ?? {}
  const toPerPivot = to === pivot ? 1 : rates[to]
  const fromPerPivot = from === pivot ? 1 : rates[from]
  if (typeof toPerPivot !== 'number' || typeof fromPerPivot !== 'number') return null
  if (!(toPerPivot > 0) || !(fromPerPivot > 0)) return null
  const rate = toPerPivot / fromPerPivot
  return Number.isFinite(rate) && rate > 0 ? rate : null
}

// Fetch one pair from the providers and cache it under today. Returns null on
// any failure — callers treat a missing rate as "cannot convert", never as 1.
async function fetchAndCacheRate(
  supabase: SupabaseClient,
  base: Currency,
  quote: Currency,
): Promise<number | null> {
  if (!adminClientConfigured()) return null

  let rate: number | null = null
  try {
    rate = await fetchCrossRate(FX_API, 'EUR', base, quote)
    if (rate === null) rate = await fetchCrossRate(`${FX_FALLBACK_API}/USD`, 'USD', base, quote)
  } catch (error) {
    logError('fx rate fetch failed', { error, base, quote })
    return null
  }
  if (rate === null) return null

  // Cache writes go through the service role: fx_rates has no authenticated
  // write policy, so a user cannot poison the shared rate table.
  try {
    const admin = createAdminClient()
    const { error } = await admin.from('fx_rates').upsert(
      { day: manilaToday(), base, quote, rate },
      { onConflict: 'day,base,quote' },
    )
    if (error) logError('fx rate cache write failed', { error })
  } catch (error) {
    logError('fx rate cache write failed', { error })
  }
  return rate
}

// Units of `to` per 1 unit of `from`, or null when no rate is available.
export async function fxRate(
  supabase: SupabaseClient,
  from: string | null | undefined,
  to: string | null | undefined,
): Promise<number | null> {
  const base = normalizeCurrency(from)
  const quote = normalizeCurrency(to)
  if (base === quote) return 1
  return (await cachedRate(supabase, base, quote)) ?? fetchAndCacheRate(supabase, base, quote)
}

// Convert an amount between currencies. Returns null when no rate exists —
// callers should display the original amount rather than a wrong number.
export async function convertAmount(
  supabase: SupabaseClient,
  amount: number,
  from: string | null | undefined,
  to: string | null | undefined,
): Promise<number | null> {
  const rate = await fxRate(supabase, from, to)
  if (rate === null) return null
  return Math.round(amount * rate * 100) / 100
}

// --- Aggregates ---------------------------------------------------------------
//
// Lists mix currencies, so totals are bucketed per currency first. A bucket
// that is a single currency needs no FX at all — the common case (one client
// currency, PHP expenses) renders exactly. Mixed buckets convert to the home
// currency when rates exist, and fall back to joined per-currency labels when
// they don't, so a missing rate can never silently distort a total.

export type MoneyPart = { amount: number; currency?: string | null }

export function bucketByCurrency(parts: MoneyPart[]): Map<string, number> {
  const buckets = new Map<string, number>()
  for (const part of parts) {
    if (!Number.isFinite(part.amount) || part.amount === 0) continue
    const currency = normalizeCurrency(part.currency)
    buckets.set(currency, (buckets.get(currency) ?? 0) + part.amount)
  }
  return buckets
}

// Sum a bucket in the home currency. Null when any currency lacks a rate.
export async function bucketInHome(
  supabase: SupabaseClient,
  bucket: Map<string, number>,
  home: string,
): Promise<number | null> {
  let total = 0
  for (const [currency, amount] of bucket) {
    const converted = await convertAmount(supabase, amount, currency, home)
    if (converted === null) return null
    total += converted
  }
  return Math.round(total * 100) / 100
}

// Display string for a set of money parts: amounts keep their own currency
// symbol — "₱1,000 + $50" — never FX-converted for display. Conversion to the
// home currency is for computations (reports, margin), not labels; callers
// that need a single home figure use bucketInHome/convertAmount directly.
export async function moneyLabel(
  _supabase: SupabaseClient,
  parts: MoneyPart[],
  home: string,
): Promise<string> {
  const bucket = bucketByCurrency(parts)
  if (bucket.size === 0) return money(0, normalizeCurrency(home))
  return [...bucket.entries()]
    .map(([currency, amount]) => money(Math.round(amount * 100) / 100, currency))
    .join(' + ')
}
