import type { NextRequest } from 'next/server'
import { authFailure, authenticate, badRequest } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { convertAmount, fxRate } from '@/lib/fx'
import { isCurrency } from '@/lib/currency'
import { manilaToday } from '@/lib/format'
import { logError } from '@/lib/log'

// Currency conversion for automation tools: the same rates the app uses for
// home-currency totals (Frankfurter/ECB fixings, cached per Manila day, with
// the open.er-api.com fallback for non-ECB currencies). `amount` is optional —
// omit it to fetch just the pair rate.
//
// GET /api/v1/fx?from=USD&to=PHP&amount=100
// → { from, to, rate, amount, converted, as_of }

export async function GET(request: NextRequest) {
  const auth = await authenticate(request)
  if (!auth.ok) return authFailure(auth)

  const params = request.nextUrl.searchParams
  const from = params.get('from')?.toUpperCase() ?? ''
  const to = params.get('to')?.toUpperCase() ?? ''

  if (!isCurrency(from) || !isCurrency(to)) {
    return badRequest(
      'invalid_currency',
      '`from` and `to` must be ISO 4217 codes from the supported list (e.g. PHP, USD, EUR).',
    )
  }

  const amountRaw = params.get('amount')
  let amount: number | null = null
  if (amountRaw !== null && amountRaw !== '') {
    amount = Number(amountRaw)
    if (!Number.isFinite(amount) || Math.abs(amount) > 1e15) {
      return badRequest('invalid_amount', '`amount` must be a finite number.')
    }
  }

  const supabase = createAdminClient()
  const rate = await fxRate(supabase, from, to)
  if (rate === null) {
    return Response.json(
      {
        error: 'rate_unavailable',
        message: `No exchange rate is available for ${from} → ${to} right now — try again later.`,
      },
      { status: 404 },
    )
  }

  let converted: number | null = null
  if (amount !== null) {
    // Same rounding the app applies everywhere: cents.
    converted = await convertAmount(supabase, amount, from, to)
    if (converted === null) {
      logError('fx api convert failed after rate lookup', { from, to })
      return Response.json(
        { error: 'rate_unavailable', message: 'Could not convert the amount right now — try again.' },
        { status: 503 },
      )
    }
  }

  return Response.json(
    {
      from,
      to,
      // Units of `to` per 1 unit of `from`.
      rate,
      amount,
      converted,
      as_of: manilaToday(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
