import 'server-only'

// Shared Redis for cross-instance state: rate-limit counters today, cached
// reads tomorrow. Upstash REST — no persistent connection, so it fits
// serverless. Everything here is optional: when the env vars are absent the
// helpers report "not configured" and callers fall back to Postgres or
// in-memory equivalents, so local dev and previews work untouched.

import { Redis } from '@upstash/redis'

let client: Redis | null | undefined

export function redisConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN,
  )
}

export function getRedis(): Redis | null {
  if (client !== undefined) return client
  if (!redisConfigured()) {
    client = null
    return client
  }
  client = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  })
  return client
}
