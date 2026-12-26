// Cross-instance rate limiting for anonymous surfaces. The in-memory
// limiters in lib/abuse-limit.ts and lib/api-rate-limit.ts throttle per
// serverless instance; this calls the rate_limit_allow RPC so every instance
// shares one counter. On any RPC failure it falls back to the in-memory
// limiter — a broken counter must not take the endpoint down.

import { createClient } from '@/lib/supabase/server'
import { allow } from '@/lib/abuse-limit'

export async function allowShared(
  key: string,
  limit: number,
  windowMs = 60_000,
): Promise<boolean> {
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
    return allow(key, limit, windowMs)
  }
}
