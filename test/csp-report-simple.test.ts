import { test, expect } from 'bun:test'
import { cspViolation } from '../lib/csp-report'

test('reads the legacy report-uri envelope', () => {
  const report = cspViolation({
    'csp-report': {
      'document-uri': 'https://app.example/i/abc',
      'violated-directive': "img-src 'self'",
      'blocked-uri': 'https://evil.example/x.png',
      'source-file': 'https://app.example/_next/static/chunk.js',
      'line-number': 12,
    },
  })
  expect(report).toEqual({
    document: 'https://app.example/i/abc',
    directive: "img-src 'self'",
    blocked: 'https://evil.example/x.png',
    source: 'https://app.example/_next/static/chunk.js',
    line: '12',
  })
})

test('reads the Reporting API envelope', () => {
  const report = cspViolation([
    { type: 'csp-violation', body: { documentURL: 'https://app.example/', effectiveDirective: "script-src 'self'", blockedURL: 'https://evil.example/x.js' } },
  ])
  expect(report?.directive).toBe("script-src 'self'")
  expect(report?.blocked).toBe('https://evil.example/x.js')
  expect(report?.line).toBeNull()
})

test('rejects garbage and caps long fields', () => {
  expect(cspViolation(null)).toBeNull()
  expect(cspViolation('nope')).toBeNull()
  expect(cspViolation({ something: 'else' })).toBeNull()

  const long = cspViolation({ 'csp-report': { 'violated-directive': 'a'.repeat(500), 'document-uri': 'b'.repeat(500) } })
  expect(long?.directive).toHaveLength(201) // 200 chars + ellipsis
  expect(long?.document).toHaveLength(201)
})
