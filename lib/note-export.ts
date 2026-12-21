// Notes export: renders the same fields the Notes page shows (title, day,
// linked project/client, plain-text body) into TXT, PDF, or DOCX. `body` is
// the plain-text column — body_html is only for the rich editor, so exports
// stay readable everywhere without an HTML renderer.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { formatDate } from './format'

export type NoteExportRow = {
  title: string | null
  body: string
  day: string | null
  projectName: string | null
  clientName: string | null
  updated_at: string
}

export const NOTE_EXPORT_FORMATS = ['txt', 'pdf', 'docx'] as const
export type NoteExportFormat = (typeof NOTE_EXPORT_FORMATS)[number]

export function parseNoteExportFormat(raw: string | null): NoteExportFormat {
  return NOTE_EXPORT_FORMATS.includes(raw as NoteExportFormat) ? (raw as NoteExportFormat) : 'txt'
}

function noteHeading(note: NoteExportRow): string {
  return note.title?.trim() || '(untitled)'
}

function noteMeta(note: NoteExportRow): string {
  const parts: string[] = []
  if (note.day) parts.push(`Date: ${formatDate(note.day)}`)
  if (note.projectName) parts.push(`Project: ${note.projectName}`)
  if (note.clientName) parts.push(`Client: ${note.clientName}`)
  parts.push(`Updated: ${formatDate(note.updated_at)}`)
  return parts.join(' · ')
}

export function notesToText(notes: NoteExportRow[]): string {
  const out: string[] = [`WorkSprout Notes — exported ${formatDate(new Date())}`, '']
  for (const note of notes) {
    out.push('─'.repeat(60))
    out.push(noteHeading(note))
    out.push(noteMeta(note))
    out.push('')
    out.push(note.body.trim())
    out.push('')
  }
  return out.join('\n')
}

// pdf-lib's built-in fonts are WinAnsi; normalise punctuation it cannot encode
// and drop anything outside Latin-1 so no glyph renders as a blank box.
const REPLACEMENTS: [RegExp, string][] = [
  [/\u20b1/g, 'PHP '],
  [/[\u2018\u2019\u201a\u201b]/g, "'"],
  [/[\u201c\u201d\u201e\u201f]/g, '"'],
  [/[\u2013\u2014]/g, '-'],
  [/\u2022/g, '-'],
  [/\u2026/g, '...'],
]

function sanitizePdf(input: string): string {
  let out = String(input ?? '')
  for (const [pattern, value] of REPLACEMENTS) out = out.replace(pattern, value)
  return out.replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/[ \t]+/g, ' ').trim()
}

const PAGE_WIDTH = 595.28 // A4
const PAGE_HEIGHT = 841.89
const MARGIN = 56
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const BODY_SIZE = 10
const LINE_HEIGHT = 14

export async function notesToPdf(notes: NoteExportRow[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const ink = rgb(0.13, 0.16, 0.15)
  const muted = rgb(0.45, 0.48, 0.46)

  const wrap = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
      let current = ''
      for (const word of sanitizePdf(paragraph).split(/\s+/).filter(Boolean)) {
        const candidate = current ? `${current} ${word}` : word
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          current = candidate
        } else {
          if (current) lines.push(current)
          current = word
        }
      }
      lines.push(current)
    }
    return lines
  }

  let page: PDFPage | null = null
  let y = 0
  const ensureSpace = (needed: number) => {
    if (!page || y - needed < MARGIN) {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
      y = PAGE_HEIGHT - MARGIN
    }
  }
  const draw = (text: string, x: number, top: number, font: PDFFont, size: number, color = ink) =>
    page!.drawText(sanitizePdf(text), { x, y: top - size, size, font, color })

  ensureSpace(40)
  draw('WorkSprout Notes', MARGIN, y, bold, 20)
  y -= 26
  draw(`Exported ${formatDate(new Date())} · ${notes.length} note${notes.length === 1 ? '' : 's'}`, MARGIN, y, regular, 9, muted)
  y -= 30

  for (const note of notes) {
    const titleLines = wrap(noteHeading(note), bold, 13, CONTENT_WIDTH)
    const metaLines = wrap(noteMeta(note), regular, 8.5, CONTENT_WIDTH)
    const bodyLines = wrap(note.body, regular, BODY_SIZE, CONTENT_WIDTH)
    const needed =
      titleLines.length * 18 + metaLines.length * 12 + bodyLines.length * LINE_HEIGHT + 26
    ensureSpace(needed)

    for (const line of titleLines) {
      ensureSpace(18)
      draw(line, MARGIN, y, bold, 13)
      y -= 18
    }
    for (const line of metaLines) {
      ensureSpace(12)
      draw(line, MARGIN, y, regular, 8.5, muted)
      y -= 12
    }
    y -= 6
    for (const line of bodyLines) {
      ensureSpace(LINE_HEIGHT)
      draw(line, MARGIN, y, regular, BODY_SIZE)
      y -= LINE_HEIGHT
    }
    y -= 22
  }

  return doc.save()
}

export async function notesToDocx(notes: NoteExportRow[]): Promise<Uint8Array> {
  const children: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun('WorkSprout Notes')],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Exported ${formatDate(new Date())} · ${notes.length} note${notes.length === 1 ? '' : 's'}`,
          italics: true,
          color: '666666',
        }),
      ],
    }),
  ]

  for (const note of notes) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun(noteHeading(note))],
      }),
      new Paragraph({
        children: [
          new TextRun({ text: noteMeta(note), italics: true, color: '666666', size: 18 }),
        ],
      }),
    )
    for (const line of note.body.split('\n')) {
      children.push(new Paragraph({ children: [new TextRun(line || ' ')] }))
    }
    children.push(new Paragraph({ children: [new TextRun('')] }))
  }

  const doc = new Document({ sections: [{ children }] })
  return Packer.toBuffer(doc)
}

/** Content headers for a notes download, with a dated filename. */
export function noteExportResponse(
  body: Uint8Array | string,
  format: NoteExportFormat,
  filenamePrefix = 'worksprout-notes',
): Response {
  const date = new Date().toISOString().slice(0, 10)
  const types: Record<NoteExportFormat, string> = {
    txt: 'text/plain; charset=utf-8',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': types[format],
      'Content-Disposition': `attachment; filename="${filenamePrefix}-${date}.${format}"`,
    },
  })
}
