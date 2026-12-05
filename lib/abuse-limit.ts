// Fixed-window, in-memory throttle for anonymous server actions.
//
// On serverless each instance keeps its own window, so this curbs bursts and
// scripted spam per instance rather than enforcing an aggregate rate; Vercel
// Firewall (or a shared store) is the real ceiling. Keys use the IP header the
// platform sets — a client-supplied x-forwarded-for is not trusted.

type Bucket = { window: number; count: number }
type HeaderReader = { get(name: string): string | null }

const WINDOW_MS = 60_000
const SWEEP_THRESHOLD = 10_000
const buckets = new Map<string, Bucket>()

/** True while `key` is still under `limit` for the current window. */
export function allow(key: string, limit: number, windowMs = WINDOW_MS, now = Date.now()): boolean {
  const window = Math.floor(now / windowMs)

  if (buckets.size > SWEEP_THRESHOLD) {
    for (const [id, bucket] of buckets) {
      if (bucket.window !== window) buckets.delete(id)
    }
  }

  const bucket = buckets.get(key)
  if (!bucket || bucket.window !== window) {
    buckets.set(key, { window, count: 1 })
    return true
  }
  if (bucket.count >= limit) return false

  bucket.count += 1
  return true
}

/** Best-effort client key; never trusts the raw x-forwarded-for header. */
export function clientKey(requestHeaders: HeaderReader): string {
  return requestHeaders.get('x-vercel-forwarded-for') || requestHeaders.get('x-real-ip') || 'unknown'
}
