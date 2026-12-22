import { test, expect } from 'bun:test'
import {
  noteExportResponse,
  notesToDocx,
  notesToPdf,
  notesToText,
  parseNoteExportFormat,
  type NoteExportRow,
} from '../lib/note-export'

const note = (over: Partial<NoteExportRow> = {}): NoteExportRow => ({
  title: 'Client call',
  body: 'Discussed scope.\nFollow up Friday.',
  day: '2026-12-15',
  projectName: 'Website rebuild',
  clientName: 'Acme Corp',
  updated_at: '2026-12-15T09:00:00Z',
  ...over,
})

test('parseNoteExportFormat accepts known formats and falls back to txt', () => {
  expect(parseNoteExportFormat('pdf')).toBe('pdf')
  expect(parseNoteExportFormat('docx')).toBe('docx')
  expect(parseNoteExportFormat('txt')).toBe('txt')
  expect(parseNoteExportFormat('exe')).toBe('txt')
  expect(parseNoteExportFormat(null)).toBe('txt')
})

test('notesToText renders title, meta, and body per note', () => {
  const text = notesToText([note()])
  expect(text).toContain('WorkSprout Notes')
  expect(text).toContain('Client call')
  expect(text).toContain('Project: Website rebuild')
  expect(text).toContain('Client: Acme Corp')
  expect(text).toContain('Discussed scope.\nFollow up Friday.')
})

test('notesToText labels untitled notes and skips empty links', () => {
  const text = notesToText([note({ title: null, projectName: null, clientName: null })])
  expect(text).toContain('(untitled)')
  expect(text).not.toContain('Project:')
  expect(text).not.toContain('Client:')
})

test('notesToPdf produces a PDF document', async () => {
  const bytes = await notesToPdf([note()])
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
})

test('notesToDocx produces a zip container', async () => {
  const bytes = await notesToDocx([note()])
  // DOCX is a zip; every zip starts with the PK signature.
  expect(bytes[0]).toBe(0x50)
  expect(bytes[1]).toBe(0x4b)
})

test('noteExportResponse ships a dated attachment per format', () => {
  for (const format of ['txt', 'pdf', 'docx'] as const) {
    const res = noteExportResponse('x', format)
    const disposition = res.headers.get('Content-Disposition') ?? ''
    expect(disposition).toContain(`worksprout-notes-`)
    expect(disposition).toContain(`.${format}"`)
    expect(res.headers.get('Content-Type')).toBeTruthy()
  }
})
