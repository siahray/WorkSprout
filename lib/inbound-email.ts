// Inbound email: webhook signature verification (Resend uses the svix scheme)
// and the Resend receiving API (fetch body + attachments after the webhook's
// metadata-only payload arrives). Like lib/email.ts, no SDK — plain fetch.

import { createHmac, timingSafeEqual } from 'node:crypto'
import { logError } from '@/lib/log'

const RESEND_API = 'https://api.resend.com'

// ---------------------------------------------------------------------------
// Svix signature verification
// ---------------------------------------------------------------------------
// Resend signs webhooks with the standard svix scheme:
//   signed = `${svix-id}.${svix-timestamp}.${rawBody}`
//   signature = base64(HMAC-SHA256(secretKey, signed))
// where secretKey is the webhook secret with its "whsec_" prefix stripped and
// the remainder base64-decoded. The signature header carries "v1,<sig>" pairs.

export const SVIX_TOLERANCE_SECONDS = 5 * 60

export function verifySvixSignature(input: {
  rawBody: string
  svixId: string | null
  svixTimestamp: string | null
  svixSignature: string | null
  secret: string
  nowSeconds?: number
}): boolean {
  const { svixId, svixTimestamp, svixSignature, secret } = input
  if (!svixId || !svixTimestamp || !svixSignature || !secret) return false

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000)
  const ts = Number(svixTimestamp)
  if (!Number.isFinite(ts) || Math.abs(now - ts) > SVIX_TOLERANCE_SECONDS) return false

  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64')
  if (key.length === 0) return false

  const expected = createHmac('sha256', key)
    .update(`${svixId}.${svixTimestamp}.${input.rawBody}`)
    .digest()

  // Header form: "v1,<b64> v1,<b64> ..." — accept if any v1 signature matches.
  for (const part of svixSignature.split(' ')) {
    const comma = part.indexOf(',')
    if (comma === -1 || part.slice(0, comma) !== 'v1') continue
    const candidate = Buffer.from(part.slice(comma + 1), 'base64')
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return true
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// Resend receiving API
// ---------------------------------------------------------------------------

export type ReceivedEmail = {
  id: string
  subject?: string | null
  from?: string | null
  to?: string | string[] | null
  html?: string | null
  text?: string | null
  headers?: Record<string, string> | null
}

export type ReceivedAttachment = {
  id: string
  filename?: string | null
  content_type?: string | null
  size?: number | null
  download_url?: string | null
}

function resendApiKey(): string | null {
  return process.env.RESEND_API_KEY?.trim() || null
}

export async function fetchReceivedEmail(emailId: string): Promise<ReceivedEmail | null> {
  const apiKey = resendApiKey()
  if (!apiKey) return null
  try {
    const res = await fetch(`${RESEND_API}/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
    })
    if (!res.ok) {
      logError('resend receiving fetch failed', { status: res.status, emailId })
      return null
    }
    return (await res.json()) as ReceivedEmail
  } catch (error) {
    logError('resend receiving fetch error', { error, emailId })
    return null
  }
}

export async function listReceivedAttachments(emailId: string): Promise<ReceivedAttachment[]> {
  const apiKey = resendApiKey()
  if (!apiKey) return []
  try {
    const res = await fetch(`${RESEND_API}/emails/receiving/${encodeURIComponent(emailId)}/attachments`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
    })
    if (!res.ok) {
      logError('resend attachments list failed', { status: res.status, emailId })
      return []
    }
    const data = (await res.json().catch(() => ({}))) as { data?: ReceivedAttachment[] }
    return data.data ?? []
  } catch (error) {
    logError('resend attachments list error', { error, emailId })
    return []
  }
}

// download_url is a short-lived signed URL — fetched directly, no auth header.
export async function downloadAttachment(downloadUrl: string): Promise<{ bytes: Uint8Array; contentType: string | null } | null> {
  try {
    const res = await fetch(downloadUrl, { cache: 'no-store' })
    if (!res.ok) {
      logError('resend attachment download failed', { status: res.status })
      return null
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type'),
    }
  } catch (error) {
    logError('resend attachment download error', { error })
    return null
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Headers come back keyed as the sender wrote them; normalize for lookup.
export function headerValue(headers: Record<string, string> | null | undefined, name: string): string | null {
  if (!headers) return null
  const lower = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value
  }
  return null
}

// "Jane Doe <jane@x.com>" -> "jane@x.com"; bare addresses pass through.
export function bareAddress(value: string | null | undefined): string {
  if (!value) return ''
  const match = value.match(/<([^<>]+)>\s*$/)
  return (match ? match[1] : value).trim().toLowerCase()
}

// Extracts every <...> token from an In-Reply-To / References value, in order.
export function messageIdTokens(value: string | null | undefined): string[] {
  if (!value) return []
  return [...value.matchAll(/<[^<>]+>/g)].map((m) => m[0])
}

// "Fwd: Re: Hello" -> "Hello" — prefixes stack, so strip until none remain.
export function cleanSubject(subject: string | null | undefined): string {
  let value = (subject ?? '').trim()
  let previous = ''
  while (value !== previous) {
    previous = value
    value = value.replace(/^(re|fwd?|aw|sv)\s*:\s*/i, '').trim()
  }
  return value
}

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  '#39': "'",
  apos: "'",
  quot: '"',
}

// Scanner rather than a tag-matching regex so malformed closing tags like
// `</script >` or unclosed blocks cannot slip past or trigger ReDoS.
function stripTagBlock(html: string, tag: 'script' | 'style'): string {
  const lower = html.toLowerCase()
  const open = `<${tag}`
  const close = `</${tag}`
  let out = ''
  let cursor = 0

  while (cursor < html.length) {
    const start = lower.indexOf(open, cursor)
    if (start === -1) {
      out += html.slice(cursor)
      break
    }
    const afterOpen = lower[start + open.length]
    if (afterOpen && !/[\s/>]/.test(afterOpen)) {
      out += html.slice(cursor, start + open.length)
      cursor = start + open.length
      continue
    }
    out += html.slice(cursor, start)
    const openEnd = html.indexOf('>', start + open.length)
    if (openEnd === -1) break

    let searchFrom = openEnd + 1
    let endClose = -1
    while (searchFrom < html.length) {
      const closeIdx = lower.indexOf(close, searchFrom)
      if (closeIdx === -1) break
      const afterClose = lower[closeIdx + close.length]
      if (!afterClose || /[\s/>]/.test(afterClose)) {
        const gt = html.indexOf('>', closeIdx + close.length)
        endClose = gt === -1 ? html.length : gt + 1
        break
      }
      searchFrom = closeIdx + close.length
    }
    if (endClose === -1) break
    out += ' '
    cursor = endClose
  }

  return out
}

export function htmlToText(html: string): string {
  const withoutScripts = stripTagBlock(stripTagBlock(html, 'script'), 'style')
  return withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    // Single-pass entity decoding prevents double-unescaping (e.g. &amp;lt; -> <).
    .replace(/&([a-z#0-9]+);/gi, (_, entity: string) => HTML_ENTITIES[entity.toLowerCase()] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function snippet(text: string | null | undefined, max = 140): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
