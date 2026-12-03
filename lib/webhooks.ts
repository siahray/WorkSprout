// Pure helpers for outbound webhooks: payload signing, endpoint URL
// validation (the SSRF guard), and the retry schedule. Kept free of I/O so the
// security-critical parts are unit-testable.

import { createHmac } from 'node:crypto'

export const WEBHOOK_MAX_ATTEMPTS = 8
export const WEBHOOK_TIMEOUT_MS = 10_000

/**
 * Signs the exact raw request body. The receiver recomputes this over the
 * bytes it received — never over a re-serialized JSON object — so the body is
 * built once and signed once.
 */
export function signWebhookPayload(secret: string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`
}

// --- URL validation ---------------------------------------------------------

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal'])

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    a >= 224 // multicast + reserved
  )
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase()
  if (normalized === '::' || normalized === '::1') return true
  if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) return true
  // IPv4-mapped (::ffff:127.0.0.1) — check the embedded v4.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized)
  if (mapped) return isPrivateIpv4(mapped[1])
  return false
}

export function isPrivateIp(ip: string): boolean {
  const version = ip.includes(':') ? 6 : 4
  return version === 6 ? isPrivateIpv6(ip) : isPrivateIpv4(ip)
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string }

/**
 * Syntax-level SSRF guard applied when an endpoint is registered: HTTPS only,
 * no credentials in the URL, and no literal private/loopback IP. DNS-level
 * resolution happens again at delivery time (see resolveAndCheckHost), which
 * is what actually stops a hostname from pointing inward.
 */
export function validateWebhookUrl(raw: string): UrlCheck {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: 'Enter a valid URL.' }
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URLs must use HTTPS.' }
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Do not put credentials in the webhook URL.' }
  }
  const host = url.hostname.toLowerCase()
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.internal')) {
    return { ok: false, error: 'That host cannot receive webhooks.' }
  }
  // IP literals: bracketed in IPv6 URLs, bare in IPv4.
  const literal = host.startsWith('[') ? host.slice(1, -1) : host
  if (/^[\d.]+$/.test(literal) || literal.includes(':')) {
    if (isPrivateIp(literal)) {
      return { ok: false, error: 'Webhook URLs cannot point at private or loopback addresses.' }
    }
  }
  return { ok: true, url }
}

// --- Retry schedule ---------------------------------------------------------

/**
 * Exponential backoff in seconds: 1m, 2m, 4m … capped at 1h. `attempts` is the
 * number of failed attempts already recorded, so the first retry waits 1m.
 */
export function nextAttemptDelaySeconds(attempts: number): number {
  return Math.min(60 * 2 ** Math.max(0, attempts - 1), 3600)
}
