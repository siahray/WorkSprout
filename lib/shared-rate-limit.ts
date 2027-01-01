// Cross-instance rate limiting for anonymous surfaces. Three tiers, tried in
// order: Redis fixed-window (fastest, one round trip), the rate_limit_allow
// Postgres RPC (shared counter, survives Redis outages), then the in-memory
// limiter (per-instance ceiling). A broken counter must never take the
// endpoint down, so every tier degrades silently to the next.

import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/abuse-limit'
import { getRedis } from '@/lib/redis'
import { logError } from '@/lib/log'

// Atomic fixed window: INCR the bucket and stamp its TTL in one script so a
// crash between the two can't leave a key that never expires. PEXPIRE runs on
// every hit — an attacked key stays alive while it's being hit, which is the
// behavior we want anyway.
const WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
if count > tonumber(ARGV[2]) then return 0 end
return 1
`

async function allowRedis(key: string, limit: number, windowMs: number): Promise<boolean | null> {
  const redis = getRedis()
  if (!redis) return null
  try {
    const result = await redis.eval(WINDOW_SCRIPT, [`rl:${key}`], [windowMs, limit])
    return result === 1
  } catch (error) {
    logError('redis rate limit failed', { error })
    return null
  }
}

async function allowPostgres(key: string, limit: number, windowMs: number): Promise<boolean | null> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('rate_limit_allow', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
    })
    if (error) throw error
    return data === true
  } catch {
    return null
  }
}

export async function allowShared(
  key: string,
  limit: number,
  windowMs = 60_000,
): Promise<boolean> {
  return (
    (await allowRedis(key, limit, windowMs)) ??
    (await allowPostgres(key, limit, windowMs)) ??
    allow(key, limit, windowMs)
  )
}
