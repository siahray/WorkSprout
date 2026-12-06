// Notes keep a plain-text `body` for previews/search and an optional
// `body_html` for the rich editor. Anything rendered as HTML goes through
// `sanitizeNoteHtml` first; the paste handler keeps external HTML out, but the
// sanitizer is the boundary that still holds if that changes.

const ALLOWED = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'div',
  'p',
  'br',
  'ul',
  'ol',
  'li',
])

const TAG = /<\/?([a-zA-Z][a-zA-Z0-9]*)(?:\s[^<>]*)?\/?>/g

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Text → HTML for plain notes and non-rich edit surfaces.
export function noteHtmlFromText(text: string): string {
  return text.split('\n').map(escapeHtml).join('<br>')
}

export function sanitizeNoteHtml(input: string): string {
  if (!input) return ''

  let out = ''
  let last = 0
  let match: RegExpExecArray | null
  TAG.lastIndex = 0

  while ((match = TAG.exec(input))) {
    // A raw '<' in text can only come from malformed markup; force it to text.
    out += input.slice(last, match.index).replace(/</g, '&lt;')
    const name = match[1].toLowerCase()
    if (ALLOWED.has(name)) {
      out += match[0].startsWith('</') ? `</${name}>` : `<${name}>`
    }
    // Unknown tags are dropped; their text content stays.
    last = TAG.lastIndex
  }

  out += input.slice(last).replace(/</g, '&lt;')
  return out
}
