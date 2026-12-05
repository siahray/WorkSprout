import { timingSafeEqual } from 'node:crypto'

// Constant-time bearer check for /api/cron. The secret is high-entropy, so
// this is defence in depth; timingSafeEqual requires buffers of equal length.
export function cronSecretMatches(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`)
  const actual = Buffer.from(header ?? '')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}
