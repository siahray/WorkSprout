// Normalises the two CSP report body shapes into the few fields worth logging.
// `report-uri` sends { "csp-report": { ... } }; the Reporting API sends
// [{ type, body: { ... } }]. Report bodies are untrusted, so every string is
// cut before it reaches a log line.

export type CspViolation = {
  document: string
  directive: string
  blocked: string
  source: string
  line: string | null
}

function pick(obj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key]
  }
  return undefined
}

function cut(value: unknown, max = 200): string {
  if (typeof value !== 'string') return ''
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/** The report's salient fields, or null when this is not a CSP violation. */
export function cspViolation(body: unknown): CspViolation | null {
  if (!body || typeof body !== 'object') return null

  const first = Array.isArray(body) ? body[0] : body
  if (!first || typeof first !== 'object') return null

  const outer = first as Record<string, unknown>
  const inner = (outer['csp-report'] ?? outer.body ?? outer) as Record<string, unknown>
  if (!inner || typeof inner !== 'object') return null

  const directive = cut(pick(inner, 'violated-directive', 'effectiveDirective'))
  if (!directive) return null

  const line = pick(inner, 'line-number', 'lineNumber')

  return {
    document: cut(pick(inner, 'document-uri', 'documentURL')),
    directive,
    blocked: cut(pick(inner, 'blocked-uri', 'blockedURL')),
    source: cut(pick(inner, 'source-file', 'sourceFile')),
    line: typeof line === 'number' ? String(line) : cut(line, 12) || null,
  }
}
