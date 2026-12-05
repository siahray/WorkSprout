import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { checkBreachedPassword } from '../lib/password-check'

const originalFetch = globalThis.fetch

function stubRange(body: string, status = 200) {
  globalThis.fetch = (async () =>
    new Response(body, { status })) as unknown as typeof fetch
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('checkBreachedPassword', () => {
  test('flags a password whose SHA-1 suffix appears in the range response', async () => {
    const password = 'password123'
    const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase()
    const suffix = sha1.slice(5)
    stubRange(`0018A45C4D1DEF81644B54AB7F969B88D65:1\n${suffix}:3482982\n0022BD`)

    const result = await checkBreachedPassword(password)
    expect(result.breached).toBe(true)
    expect(result.count).toBe(3482982)
  })

  test('sends only the 5-char prefix to the API (k-anonymity)', async () => {
    let requestedUrl = ''
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input)
      return new Response('00000:1', { status: 200 })
    }) as unknown as typeof fetch

    await checkBreachedPassword('correct-horse-battery-staple')
    const prefix = requestedUrl.split('/range/')[1]
    expect(prefix).toHaveLength(5)
    expect(requestedUrl).not.toContain('correct-horse')
  })

  test('passes when the suffix is absent', async () => {
    stubRange('0018A45C4D1DEF81644B54AB7F969B88D65:1\nFFFFFFFFFFFFFFFFFFFFFFFFFFFF:999')
    const result = await checkBreachedPassword('a-unique-password-zzz')
    expect(result.breached).toBe(false)
    expect(result.count).toBe(0)
  })

  test('fails open on HTTP errors and network failures', async () => {
    stubRange('oops', 500)
    expect((await checkBreachedPassword('anything')).breached).toBe(false)

    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    expect((await checkBreachedPassword('anything')).breached).toBe(false)
  })
})
