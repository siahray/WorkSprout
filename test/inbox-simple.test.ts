import { describe, expect, test } from 'bun:test'
import {
  bareAddress,
  cleanSubject,
  htmlToText,
  messageIdTokens,
  snippet,
  verifySvixSignature,
} from '@/lib/inbound-email'

// Vector generated with the svix scheme: base64(HMAC-SHA256(key, "id.ts.body"))
// where key = base64-decoded secret minus the "whsec_" prefix.
const SECRET = 'whsec_aW5ib3VuZC10ZXN0LXNlY3JldC1rZXktMDEyMzQ1Njc4OQ=='
const ID = 'msg_test123'
const TS = '1730000000'
const BODY = '{"type":"email.received","data":{"email_id":"abc"}}'
const SIG = 'kSyCk7JWrWMjoD/Fr0GNlK2oF55AiU447GqyAtHD1lI='
const NOW = 1730000000 // exactly the signed timestamp

function verify(overrides: Partial<Parameters<typeof verifySvixSignature>[0]> = {}) {
  return verifySvixSignature({
    rawBody: BODY,
    svixId: ID,
    svixTimestamp: TS,
    svixSignature: `v1,${SIG}`,
    secret: SECRET,
    nowSeconds: NOW,
    ...overrides,
  })
}

describe('verifySvixSignature', () => {
  test('accepts a correctly signed payload', () => {
    expect(verify()).toBe(true)
  })

  test('accepts a signature among several v1 candidates', () => {
    expect(verify({ svixSignature: `v1,bm90LXRoZS1yaWdodC1vbmU= v1,${SIG}` })).toBe(true)
  })

  test('rejects a tampered body', () => {
    expect(verify({ rawBody: BODY.replace('abc', 'xyz') })).toBe(false)
  })

  test('rejects the wrong secret', () => {
    expect(verify({ secret: 'whsec_d3Jvbmc=' })).toBe(false)
  })

  test('rejects a stale timestamp outside the tolerance window', () => {
    expect(verify({ nowSeconds: NOW + 6 * 60 })).toBe(false)
  })

  test('rejects missing headers', () => {
    expect(verify({ svixSignature: null })).toBe(false)
    expect(verify({ svixId: null })).toBe(false)
    expect(verify({ svixTimestamp: null })).toBe(false)
  })

  test('rejects non-v1 signature schemes', () => {
    expect(verify({ svixSignature: `v2,${SIG}` })).toBe(false)
  })
})

describe('bareAddress', () => {
  test('extracts the address from a display-name form', () => {
    expect(bareAddress('Jane Doe <Jane@Example.com>')).toBe('jane@example.com')
  })
  test('passes bare addresses through lowercased', () => {
    expect(bareAddress('JOHN@X.COM')).toBe('john@x.com')
  })
  test('empty input yields empty string', () => {
    expect(bareAddress(null)).toBe('')
    expect(bareAddress('')).toBe('')
  })
})

describe('cleanSubject', () => {
  test('strips reply/forward prefixes', () => {
    expect(cleanSubject('Re: Fwd: Invoice question')).toBe('Invoice question')
    expect(cleanSubject('AW: Hola')).toBe('Hola')
  })
  test('keeps a plain subject', () => {
    expect(cleanSubject('Project update')).toBe('Project update')
  })
})

describe('messageIdTokens', () => {
  test('extracts angle-bracket ids in order', () => {
    expect(messageIdTokens('<a@x> <b@x>')).toEqual(['<a@x>', '<b@x>'])
    expect(messageIdTokens('no ids here')).toEqual([])
    expect(messageIdTokens(null)).toEqual([])
  })
})

describe('htmlToText', () => {
  test('drops tags and decodes common entities', () => {
    expect(htmlToText('<p>Hi &amp; bye</p><script>x()</script>')).toContain('Hi & bye')
    expect(htmlToText('<p>Hi &amp; bye</p><script>x()</script>')).not.toContain('x()')
  })
  test('strips script and style blocks with spaced or attribute-bearing end tags', () => {
    expect(htmlToText('<p>Hello</p><script>evil()</script ><style>body{}</style foo>')).toBe('Hello')
  })
  test('does not double-unescape entities', () => {
    expect(htmlToText('<p>&amp;lt;tag&amp;gt; &amp;mdash;</p>')).toBe('&lt;tag&gt; &mdash;')
  })
  test('turns block ends into newlines', () => {
    expect(htmlToText('<p>one</p><p>two</p>')).toBe('one\ntwo')
  })
})

describe('snippet', () => {
  test('flattens whitespace and truncates', () => {
    expect(snippet('  hello\n\n world  ')).toBe('hello world')
    expect(snippet('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`)
    expect(snippet(null)).toBe('')
  })
})
