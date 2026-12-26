import { NextResponse } from 'next/server'
import { logWarn } from '@/lib/log'
import { cspViolation } from '@/lib/csp-report'
import { clientKey } from '@/lib/abuse-limit'
import { allowShared } from '@/lib/shared-rate-limit'

// Browsers POST Content-Security-Policy violations here (see `report-uri` in
// next.config.ts). The body is untrusted: cap it, throttle the sender, and log
// only the normalised fields so one violation is one short log line.

const MAX_BYTES = 20_000

export async function POST(request: Request) {
  if (!(await allowShared(`csp:${clientKey(request.headers)}`, 30, 60_000))) {
    return new NextResponse(null, { status: 429 })
  }

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    return new NextResponse(null, { status: 413 })
  }

  let body: unknown
  try {
    const raw = await request.text()
    if (raw.length > MAX_BYTES) return new NextResponse(null, { status: 413 })
    body = JSON.parse(raw)
  } catch {
    return new NextResponse(null, { status: 400 })
  }

  const report = cspViolation(body)
  if (report) logWarn('csp violation', { report })

  return new NextResponse(null, { status: 204 })
}
