// Pre-beta smoke test: hits a running WorkSprout instance and, when
// SUPABASE_SERVICE_ROLE_KEY is provided, checks money-path invariants in the
// database directly. Read-only — it creates nothing and deletes nothing.
//
// Usage:
//   SMOKE_BASE_URL=https://worksprout.app bun scripts/smoke.ts
//   # local:  bun run dev &   SMOKE_BASE_URL=http://localhost:3000 bun scripts/smoke.ts
//
// Optional env:
//   SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL  — required for DB checks
//   SUPABASE_SERVICE_ROLE_KEY                — required for DB checks
//   SMOKE_API_KEY                            — a live wsp_live_… key; when set,
//                                             /api/v1/fx is also exercised
//                                             with real auth.

export {}

const base = (process.env.SMOKE_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const apiKey = process.env.SMOKE_API_KEY

type Check = { name: string; ok: boolean; detail?: string }
const results: Check[] = []

function record(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function get(path: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, { headers, redirect: 'manual' })
  const text = await res.text()
  return { status: res.status, text, headers: res.headers }
}

// --- HTTP surface -----------------------------------------------------------

{
  const health = await get('/api/health')
  let ok = health.status === 200
  let detail = health.text.slice(0, 120)
  try {
    const body = JSON.parse(health.text)
    ok = ok && body.status === 'ok' && body.database === 'up'
    detail = JSON.stringify(body)
  } catch {
    ok = false
  }
  record('GET /api/health reports ok', ok, detail)
}

{
  const res = await get('/api/v1/clients')
  record('GET /api/v1/clients rejects missing API key', res.status === 401, `status ${res.status}`)
}

{
  const res = await get('/api/v1/fx?from=USD&to=PHP')
  record('GET /api/v1/fx rejects missing API key', res.status === 401, `status ${res.status}`)
}

{
  const res = await get('/api/v1/fx?from=USD&to=PHP', { authorization: 'Bearer wsp_live_invalid' })
  record('GET /api/v1/fx rejects invalid API key', res.status === 401, `status ${res.status}`)
}

{
  const res = await get('/dashboard')
  record('GET /dashboard redirects anonymous users', res.status >= 300 && res.status < 400, `status ${res.status}`)
}

{
  const res = await get('/i/00000000-0000-0000-0000-000000000000')
  record('GET /i/<unknown-token> is not a server error', res.status === 404, `status ${res.status}`)
}

{
  const res = await get('/api/cron')
  // 503 when CRON_SECRET is unset, 401 when set but wrong/missing — both mean
  // the endpoint is not open.
  record('GET /api/cron is not open', res.status === 401 || res.status === 503, `status ${res.status}`)
}

if (apiKey) {
  const res = await get('/api/v1/fx?from=USD&to=PHP&amount=100', { authorization: `Bearer ${apiKey}` })
  let ok = res.status === 200
  let detail = `status ${res.status}`
  try {
    const body = JSON.parse(res.text)
    ok = ok && typeof body.rate === 'number' && body.rate > 0 && typeof body.converted === 'number'
    detail = `rate=${body.rate} converted=${body.converted} as_of=${body.as_of}`
  } catch {
    ok = false
  }
  record('GET /api/v1/fx converts with a live key', ok, detail)
}

// --- Database invariants (service role, read-only) ---------------------------

if (supabaseUrl && serviceKey) {
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` }

  async function count(table: string, filter: string): Promise<number | null> {
    const res = await fetch(`${supabaseUrl}/rest/v1/${table}?select=id&${filter}&limit=0`, {
      headers: { ...headers, prefer: 'count=exact' },
    })
    if (!res.ok) return null
    // content-range looks like `*/42` when no rows are returned.
    const total = res.headers.get('content-range')?.split('/')[1]
    return total ? Number(total) : null
  }

  // A confirmed claim must always point at a payment — the RPC guarantees it,
  // this catches any row that slipped in another way.
  const orphanClaims = await count('payment_claims', 'status=eq.confirmed&payment_id=is.null')
  record('no confirmed payment_claims without a payment', orphanClaims === 0, `found ${orphanClaims}`)

  // Invoice arithmetic: total must equal subtotal + tax_amount (±1 cent for
  // rounding). Drift here means a write path bypassed the tax recompute.
  const res = await fetch(
    `${supabaseUrl}/rest/v1/invoices?select=id,number,subtotal,tax_amount,total&limit=1000`,
    { headers },
  )
  if (res.ok) {
    const rows = (await res.json()) as { number: string; subtotal: number; tax_amount: number; total: number }[]
    const drifted = rows.filter(
      (r) => Math.abs(Number(r.total) - (Number(r.subtotal) + Number(r.tax_amount))) > 0.011,
    )
    record(
      'invoice totals equal subtotal + tax_amount',
      drifted.length === 0,
      drifted.length ? drifted.map((r) => r.number).join(', ') : `${rows.length} invoices checked`,
    )
  } else {
    record('invoice totals equal subtotal + tax_amount', false, `query failed: ${res.status}`)
  }

  // Every payment must belong to a real invoice — the embedded resource comes
  // back null when the join finds nothing.
  const payRes = await fetch(`${supabaseUrl}/rest/v1/payments?select=id,invoice:invoices(id)&limit=1000`, { headers })
  if (payRes.ok) {
    const rows = (await payRes.json()) as { invoice: { id: string } | null }[]
    const orphans = rows.filter((r) => r.invoice === null).length
    record('every payment resolves to an invoice', orphans === 0, `${orphans} orphans in ${rows.length} payments`)
  } else {
    record('every payment resolves to an invoice', false, `query failed: ${payRes.status}`)
  }
} else {
  console.log('SKIP  database checks — set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY')
}

// --- Summary -----------------------------------------------------------------

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) {
  console.log('Failed:')
  for (const f of failed) console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`)
  process.exit(1)
}
