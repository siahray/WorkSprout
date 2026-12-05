// Breached-password check against the HaveIBeenPwned Pwned Passwords API.
//
// Supabase's built-in leaked-password protection is a Pro-plan feature, so
// this is the free-tier equivalent: the k-anonymity range API means only the
// first 5 hex chars of the SHA-1 hash ever leave the server — the password
// itself and the rest of the hash stay here.
//
// Fails OPEN: if the API is unreachable or returns something unexpected the
// password is allowed. A breach check should never lock a user out because a
// third-party service is down.

import { createHash } from 'node:crypto'

const RANGE_URL = 'https://api.pwnedpasswords.com/range'
const TIMEOUT_MS = 5_000

export type BreachCheck = { breached: boolean; count: number }

export async function checkBreachedPassword(password: string): Promise<BreachCheck> {
  const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase()
  const prefix = sha1.slice(0, 5)
  const suffix = sha1.slice(5)

  try {
    const response = await fetch(`${RANGE_URL}/${prefix}`, {
      headers: { 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) return { breached: false, count: 0 }

    const body = await response.text()
    for (const line of body.split('\n')) {
      const [hashSuffix, countText] = line.trim().split(':')
      if (hashSuffix === suffix) {
        return { breached: true, count: Number.parseInt(countText ?? '0', 10) || 0 }
      }
    }
    return { breached: false, count: 0 }
  } catch {
    return { breached: false, count: 0 }
  }
}
