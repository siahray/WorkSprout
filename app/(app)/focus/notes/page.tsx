import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { sanitizeNoteHtml } from '@/lib/note-html'
import { btnSecondary, focus } from '@/lib/ui'
import { deleteNote, saveNote, summarizeNote, createNoteFolder, deleteNoteFolder } from '../actions'
import { aiConfigured } from '@/lib/ai/provider'
import type { NoteData } from '../note-card'
import { NotesGallery } from '../notes-gallery'

export const metadata: Metadata = {
  title: 'Notes · WorkSprout',
}

export default async function FocusNotesPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const now = new Date()

  const [projectsRes, clientsRes, notesRes, foldersRes] = await Promise.all([
    supabase.from('projects').select('id, name').order('name', { ascending: true }),
    supabase.from('clients').select('id, name').is('archived_at', null).order('name', { ascending: true }),
    supabase
      .from('notes')
      .select(
        'id, title, body, body_html, day, project_id, client_id, folder_id, updated_at, project:projects(name), client:clients(name)',
      )
      .order('updated_at', { ascending: false })
      .limit(200),
    supabase.from('note_folders').select('id, name').order('name', { ascending: true }),
  ])

  const projects = (projectsRes.data ?? []) as { id: string; name: string }[]
  const clients = (clientsRes.data ?? []) as { id: string; name: string }[]
  const folders = (foldersRes.data ?? []) as { id: string; name: string }[]
  const notes: NoteData[] = ((notesRes.data ?? []) as unknown as {
    id: string
    title: string | null
    body: string
    body_html: string | null
    day: string | null
    project_id: string | null
    client_id: string | null
    folder_id: string | null
    project: { name: string } | null
    client: { name: string } | null
    updated_at: string
  }[]).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    body_html: row.body_html ? sanitizeNoteHtml(row.body_html) : null,
    day: row.day,
    project_id: row.project_id,
    client_id: row.client_id,
    folder_id: row.folder_id,
    projectName: row.project?.name ?? null,
    clientName: row.client?.name ?? null,
    updated_at: row.updated_at,
  }))

  return (
    <>
      <PageHeader
        back={<BackLink href="/focus" label="Focus" />}
        eyebrow="Focus"
        title="Notes"
        description="Capture thoughts, daily jots, and client or project notes."
      >
      </PageHeader>

      <NotesGallery
        notes={notes}
        projects={projects}
        clients={clients}
        folders={folders}
        saveAction={saveNote}
        deleteAction={deleteNote}
        createFolderAction={createNoteFolder}
        deleteFolderAction={deleteNoteFolder}
        summarizeAction={aiConfigured() ? summarizeNote : undefined}
        nowMs={now.getTime()}
      />
    </>
  )
}
