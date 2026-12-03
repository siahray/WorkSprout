// Per-key rate limiting for /api/v1: a fixed-window counter, 120 requests per
// minute per API key. In-memory, so on serverless each instance keeps its own
// window — a caller can exceed the nominal limit by the instance count, which
// is the accepted trade for "simple" in the plan. The window also caps Map
// growth: expired buckets are swept once the map gets large.

export const API_RATE_LIMIT = 120
const WINDOW_MS = 60_000
const SWEEP_THRESHOLD = 5_000

type Bucket = { window: number; count: number }

const buckets = new Map<string, Bucket>()

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number }

export function rateLimit(keyId: string, now: number = Date.now()): RateLimitResult {
  const window = Math.floor(now / WINDOW_MS)

  if (buckets.size > SWEEP_THRESHOLD) {
    for (const [id, bucket] of buckets) {
      if (bucket.window < window) buckets.delete(id)
    }
  }

  const bucket = buckets.get(keyId)
  if (!bucket || bucket.window !== window) {
    buckets.set(keyId, { window, count: 1 })
    return { ok: true }
  }
  bucket.count += 1
  if (bucket.count <= API_RATE_LIMIT) return { ok: true }

  const retryAfterSeconds = Math.max(1, Math.ceil(((window + 1) * WINDOW_MS - now) / 1000))
  return { ok: false, retryAfterSeconds }
}
