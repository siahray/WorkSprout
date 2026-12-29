import 'server-only'

// Tiny read-through cache on Redis. Values are JSON — keep them small and
// non-sensitive-adjacent; this is a cache, not a store, so anything cached
// must be reconstructable from the database at any time.

import { getRedis } from '@/lib/redis'
import { logError } from '@/lib/log'

export async function cachedJson<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const redis = getRedis()
  if (!redis) return fetcher()

  try {
    const hit = await redis.get<string>(key)
    if (hit != null) return JSON.parse(hit) as T
  } catch (error) {
    logError('cache read failed', { key, error })
  }

  const value = await fetcher()
  try {
    await redis.set(key, JSON.stringify(value), { ex: ttlSeconds })
  } catch (error) {
    logError('cache write failed', { key, error })
  }
  return value
}

export async function cacheDelete(key: string): Promise<void> {
  const redis = getRedis()
  if (!redis) return
  try {
    await redis.del(key)
  } catch (error) {
    logError('cache delete failed', { key, error })
  }
}
