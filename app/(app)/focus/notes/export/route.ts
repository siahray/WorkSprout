import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  noteExportResponse,
  notesToDocx,
  notesToPdf,
  notesToText,
  parseNoteExportFormat,
  type NoteExportRow,
} from '@/lib/note-export'

type NoteDbRow = {
  title: string | null
  body: string
  day: string | null
  updated_at: string
  project: { name: string } | null
  client: { name: string } | null
}

/**
 * Download a single note as TXT, PDF, or DOCX. Requires ?id= (the per-note
 * export links on each card) plus ?format=; the file contains only that
 * note — there is intentionally no bulk export.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return new Response('Unauthorized', { status: 401 })

  const format = parseNoteExportFormat(request.nextUrl.searchParams.get('format'))
  const id = request.nextUrl.searchParams.get('id')
  if (!id) return new Response('Missing note id', { status: 400 })

  const { data: row, error } = await supabase
    .from('notes')
    .select('title, body, day, updated_at, project:projects(name), client:clients(name)')
    .eq('id', id)
    .maybeSingle()
  if (error) return new Response('Failed to load note', { status: 500 })
  if (!row) return new Response('Note not found', { status: 404 })

  const dbRow = row as unknown as NoteDbRow
  const note: NoteExportRow = {
    title: dbRow.title,
    body: dbRow.body,
    day: dbRow.day,
    projectName: dbRow.project?.name ?? null,
    clientName: dbRow.client?.name ?? null,
    updated_at: dbRow.updated_at,
  }

  const slug =
    (dbRow.title ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'untitled'
  const filenamePrefix = `worksprout-note-${slug}`

  if (format === 'pdf') return noteExportResponse(await notesToPdf([note]), 'pdf', filenamePrefix)
  if (format === 'docx') return noteExportResponse(await notesToDocx([note]), 'docx', filenamePrefix)
  return noteExportResponse(notesToText([note]), 'txt', filenamePrefix)
}
