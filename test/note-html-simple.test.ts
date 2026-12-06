import { describe, expect, test } from 'bun:test'
import { noteHtmlFromText, sanitizeNoteHtml } from '../lib/note-html'

describe('sanitizeNoteHtml', () => {
  test('keeps the formatting tags the editor produces', () => {
    expect(sanitizeNoteHtml('<b>Bold</b> <i>it</i> <u>under</u>')).toBe(
      '<b>Bold</b> <i>it</i> <u>under</u>',
    )
    expect(sanitizeNoteHtml('<ul><li>One</li></ul><ol><li>Two</li></ol>')).toBe(
      '<ul><li>One</li></ul><ol><li>Two</li></ol>',
    )
  })

  test('drops attributes and unknown tags', () => {
    expect(sanitizeNoteHtml('<b onclick="alert(1)">Hi</b>')).toBe('<b>Hi</b>')
    expect(sanitizeNoteHtml('<foo>text</foo>')).toBe('text')
    expect(sanitizeNoteHtml('<img src=x onerror=alert(1)>bad')).toBe('bad')
  })

  test('neutralises script and stray markup', () => {
    expect(sanitizeNoteHtml('<script>alert(1)</script>')).toBe('alert(1)')
    expect(sanitizeNoteHtml('1 < 2')).toBe('1 &lt; 2')
  })
})

describe('noteHtmlFromText', () => {
  test('escapes text and turns newlines into line breaks', () => {
    expect(noteHtmlFromText('a & b\n<c>')).toBe('a &amp; b<br>&lt;c&gt;')
  })
})
