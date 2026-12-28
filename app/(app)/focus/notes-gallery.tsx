'use client'

import { useActionState, useMemo, useRef, useState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SubmitButton } from '@/components/ui/submit-button'
import { useRouter } from 'next/navigation'
import { formatDate } from '@/lib/format'
import { btnSecondary, card, focus, input } from '@/lib/ui'
import type { FormState } from '@/lib/validation'
import type { NoteAction, NoteSaveAction, NoteSummaryAction } from './note-utils'
import {
  groupNotesByTime,
  noteHeading,
  notePreview,
  type FolderFilter,
} from './note-utils'
import { NoteEditorPane } from './note-editor-pane'
import type { NoteData } from './note-card'

function SidebarSection({
  title,
  action,
  children,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <details className="group/sec" open>
      <summary
        className={`flex cursor-pointer list-none items-center gap-1 rounded-control px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-ink-3 uppercase transition-colors hover:text-ink-2 ${focus} [&::-webkit-details-marker]:hidden`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0 transition-transform group-open/sec:rotate-180"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {action}
      </summary>
      {children}
    </details>
  )
}

function FolderIcon({ kind }: { kind: 'all' | 'dated' | 'folder' | 'project' | 'client' }) {
  const paths: Record<typeof kind, string> = {
    all: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
    dated: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    folder: 'M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2Z',
    project: 'M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2Z',
    client: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  }
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={paths[kind]} />
    </svg>
  )
}

export function NotesGallery({
  notes,
  projects,
  clients,
  folders,
  saveAction,
  deleteAction,
  createFolderAction,
  deleteFolderAction,
  summarizeAction,
  nowMs,
}: {
  notes: NoteData[]
  projects: { id: string; name: string }[]
  clients: { id: string; name: string }[]
  folders: { id: string; name: string }[]
  saveAction: NoteSaveAction
  deleteAction: NoteAction
  createFolderAction: NoteAction
  deleteFolderAction: NoteAction
  summarizeAction?: NoteSummaryAction
  nowMs: number
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<FolderFilter>({ kind: 'all' })
  const [selectedId, setSelectedId] = useState<string | 'new'>(() => notes[0]?.id ?? 'new')
  const [showSidebar, setShowSidebar] = useState(true)
  const [mobileView, setMobileView] = useState<'list' | 'editor'>('list')
  const [pendingSelectId, setPendingSelectId] = useState<string | 'new' | null>(null)
  const dirtyRef = useRef(false)

  // Sidebar folder creation. The server revalidates the page, so refresh the
  // route to pick up the new folder in the props.
  const [addingFolder, setAddingFolder] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [folderState, folderFormAction] = useActionState(
    async (prev: FormState, formData: FormData) => {
      const result = await createFolderAction(prev, formData)
      if (result.ok) {
        setFolderName('')
        setAddingFolder(false)
        router.refresh()
      }
      return result
    },
    {},
  )

  // Autosaves don't revalidate the route, so the gallery keeps its own copy of
  // the list and merges each save locally. When the server props do refresh
  // (navigation, other Focus actions), the fresh list wins again.
  const [items, setItems] = useState(notes)
  const [prevNotes, setPrevNotes] = useState(notes)
  if (prevNotes !== notes) {
    setPrevNotes(notes)
    setItems(notes)
  }

  function handleNoteSaved(saved: {
    id: string | null
    title: string
    body: string
    bodyHtml: string
    day: string | null
    projectId: string
    clientId: string
    folderId: string
  }) {
    if (!saved.id) return
    setItems((prev) => {
      const existing = prev.find((n) => n.id === saved.id)
      const row: NoteData = {
        id: saved.id!,
        title: saved.title || null,
        body: saved.body,
        body_html: saved.bodyHtml || null,
        // Inserts come back with the server-stamped day; updates keep theirs.
        day: saved.day ?? existing?.day ?? null,
        project_id: saved.projectId || null,
        client_id: saved.clientId || null,
        folder_id: saved.folderId || null,
        projectName: projects.find((p) => p.id === saved.projectId)?.name ?? null,
        clientName: clients.find((c) => c.id === saved.clientId)?.name ?? null,
        updated_at: new Date().toISOString(),
      }
      const next = existing
        ? prev.map((n) => (n.id === row.id ? { ...n, ...row } : n))
        : [row, ...prev]
      return next.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    })
  }

  const datedCount = useMemo(() => items.filter((n) => Boolean(n.day)).length, [items])

  const projectCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const n of items) {
      if (n.project_id) map.set(n.project_id, (map.get(n.project_id) ?? 0) + 1)
    }
    return map
  }, [items])

  const clientCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const n of items) {
      if (n.client_id) map.set(n.client_id, (map.get(n.client_id) ?? 0) + 1)
    }
    return map
  }, [items])

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const n of items) {
      if (n.folder_id) map.set(n.folder_id, (map.get(n.folder_id) ?? 0) + 1)
    }
    return map
  }, [items])

  const folderNotes = useMemo(() => {
    return items.filter((note) => {
      if (folder.kind === 'dated') return Boolean(note.day)
      if (folder.kind === 'folder') return note.folder_id === folder.id
      if (folder.kind === 'project') return note.project_id === folder.id
      if (folder.kind === 'client') return note.client_id === folder.id
      return true
    })
  }, [items, folder])

  const visibleNotes = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return folderNotes
    return folderNotes.filter(
      (note) =>
        note.title?.toLowerCase().includes(needle) ||
        note.body.toLowerCase().includes(needle) ||
        note.projectName?.toLowerCase().includes(needle) ||
        note.clientName?.toLowerCase().includes(needle),
    )
  }, [folderNotes, query])

  const grouped = useMemo(() => groupNotesByTime(visibleNotes, nowMs), [visibleNotes, nowMs])

  const activeNote =
    selectedId === 'new' ? null : (items.find((n) => n.id === selectedId) ?? visibleNotes[0] ?? null)

  const folderTitle =
    folder.kind === 'all'
      ? 'All Notes'
      : folder.kind === 'dated'
        ? 'Daily Notes'
        : folder.label

  // New notes started inside a folder inherit that link, so the folder gets the
  // note without the user re-picking it in the editor.
  const folderProjectId = folder.kind === 'project' ? folder.id : ''
  const folderClientId = folder.kind === 'client' ? folder.id : ''
  const newNoteFolderId = folder.kind === 'folder' ? folder.id : ''

  function pickFolder(next: FolderFilter) {
    setFolder(next)
    setMobileView('list')
  }

  // Switching the editor's note remounts it — confirm first if edits are
  // unsaved, otherwise they'd vanish without warning.
  function guardedSelect(id: string | 'new') {
    if (id === selectedId) return
    if (dirtyRef.current) {
      setPendingSelectId(id)
      return
    }
    dirtyRef.current = false
    setSelectedId(id)
    setMobileView('editor')
  }

  function startNewNote() {
    guardedSelect('new')
  }

  return (
    <div
      className={`${card} grid overflow-hidden ${
        showSidebar
          ? 'lg:grid-cols-[210px_280px_minmax(0,1fr)]'
          : 'lg:grid-cols-[280px_minmax(0,1fr)]'
      }`}
    >
      {/* Pane 1: Folders sidebar */}
      {showSidebar && (
        <aside
          className={`border-b border-line bg-canvas/60 p-3 lg:border-r lg:border-b-0 ${
            mobileView === 'editor' ? 'hidden lg:block' : 'block'
          }`}
        >
          <SidebarSection
            title="Folders"
            action={
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  setAddingFolder((open) => !open)
                }}
                aria-label={addingFolder ? 'Cancel new folder' : 'New folder'}
                title={addingFolder ? 'Cancel new folder' : 'New folder'}
                className={`inline-flex h-5 w-5 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-panel hover:text-ink ${focus}`}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            }
          >
          <ul className="space-y-0.5">
            {(
              [
                { key: 'all', label: 'All Notes', count: items.length, filter: { kind: 'all' } as FolderFilter },
                { key: 'dated', label: 'Daily Notes', count: datedCount, filter: { kind: 'dated' } as FolderFilter },
              ] as const
            ).map((item) => {
              const active = folder.kind === item.key
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => pickFolder(item.filter)}
                    className={`flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm transition-colors ${focus} ${
                      active
                        ? 'bg-ink font-semibold text-white'
                        : 'text-ink-2 hover:bg-panel hover:text-ink'
                    }`}
                  >
                    <FolderIcon kind={item.key} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    <span className={`text-xs tabular-nums ${active ? 'text-white/75' : 'text-ink-3'}`}>
                      {item.count}
                    </span>
                  </button>
                </li>
              )
            })}

            {folders.map((f) => {
              const active = folder.kind === 'folder' && folder.id === f.id
              const count = folderCounts.get(f.id) ?? 0
              return (
                <li key={f.id} className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => pickFolder({ kind: 'folder', id: f.id, label: f.name })}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm transition-colors ${focus} ${
                      active
                        ? 'bg-ink font-semibold text-white'
                        : 'text-ink-2 hover:bg-panel hover:text-ink'
                    }`}
                  >
                    <FolderIcon kind="folder" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className={`text-xs tabular-nums ${active ? 'text-white/75' : 'text-ink-3'}`}>
                      {count}
                    </span>
                  </button>
                  <ConfirmAction
                    action={async (prev, formData) => {
                      const result = await deleteFolderAction(prev, formData)
                      if (result.ok) {
                        if (folder.kind === 'folder' && folder.id === f.id) {
                          setFolder({ kind: 'all' })
                        }
                        router.refresh()
                      }
                      return result
                    }}
                    id={f.id}
                    confirmLabel="Delete"
                    message={`Delete the "${f.name}" folder? Its notes stay in All Notes.`}
                    className={`rounded-control p-1.5 text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger ${focus}`}
                    errorClassName="max-w-[80px] text-[11px] font-medium text-danger"
                  >
                    <span className="sr-only">Delete folder</span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                    </svg>
                  </ConfirmAction>
                </li>
              )
            })}

            {addingFolder && (
              <li>
                <form action={folderFormAction} className="flex items-center gap-1.5 px-1 pt-1">
                  <input
                    name="name"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    maxLength={60}
                    placeholder="Folder name"
                    aria-label="New folder name"
                    className={`${input} py-1! text-xs`}
                  />
                  <SubmitButton
                    pendingText="…"
                    className={`${btnSecondary} shrink-0 px-2! py-1! text-xs`}
                  >
                    Add
                  </SubmitButton>
                </form>
                {folderState.error && (
                  <p role="alert" className="mt-1 px-1 text-[11px] font-medium text-danger">
                    {folderState.error}
                  </p>
                )}
              </li>
            )}
          </ul>
          </SidebarSection>

          {projects.length > 0 && (
            <div className="mt-4">
              <SidebarSection title="Projects">
              <ul className="space-y-0.5">
                {projects.map((p) => {
                  const active = folder.kind === 'project' && folder.id === p.id
                  const count = projectCounts.get(p.id) ?? 0
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => pickFolder({ kind: 'project', id: p.id, label: p.name })}
                        className={`flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm transition-colors ${focus} ${
                          active
                            ? 'bg-ink font-semibold text-white'
                            : 'text-ink-2 hover:bg-panel hover:text-ink'
                        }`}
                      >
                        <FolderIcon kind="project" />
                        <span className="min-w-0 flex-1 truncate">{p.name}</span>
                        <span className={`text-xs tabular-nums ${active ? 'text-white/75' : 'text-ink-3'}`}>
                          {count}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              </SidebarSection>
            </div>
          )}

          {clients.length > 0 && (
            <div className="mt-4">
              <SidebarSection title="Clients">
              <ul className="space-y-0.5">
                {clients.map((c) => {
                  const active = folder.kind === 'client' && folder.id === c.id
                  const count = clientCounts.get(c.id) ?? 0
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => pickFolder({ kind: 'client', id: c.id, label: c.name })}
                        className={`flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm transition-colors ${focus} ${
                          active
                            ? 'bg-ink font-semibold text-white'
                            : 'text-ink-2 hover:bg-panel hover:text-ink'
                        }`}
                      >
                        <FolderIcon kind="client" />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        <span className={`text-xs tabular-nums ${active ? 'text-white/75' : 'text-ink-3'}`}>
                          {count}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              </SidebarSection>
            </div>
          )}
        </aside>
      )}

      {/* Pane 2: Note list */}
      <div
        className={`flex max-h-[640px] flex-col border-b border-line bg-panel lg:border-r lg:border-b-0 ${
          mobileView === 'editor' ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="space-y-2.5 border-b border-line p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">{folderTitle}</h2>
              <p className="text-xs text-ink-3">
                {visibleNotes.length} {visibleNotes.length === 1 ? 'note' : 'notes'}
              </p>
            </div>
            <button
              type="button"
              onClick={startNewNote}
              className={`${btnSecondary} px-2.5! py-1! text-xs ${focus}`}
            >
              + New
            </button>
          </div>

          <div className="relative">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-4"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search notes"
              className={`${input} py-1.5! pl-8! text-xs`}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="px-3 py-10 text-center text-xs text-ink-3">
              {items.length === 0 ? 'No notes yet.' : 'No notes match this filter.'}
            </div>
          ) : (
            <div className="space-y-4">
              {grouped.map((group) => (
                <div key={group.label}>
                  <p className="px-2.5 pb-1 text-[11px] font-semibold text-ink-3">{group.label}</p>
                  <ul className="space-y-0.5">
                    {group.items.map((note) => {
                      const isSelected = activeNote?.id === note.id && selectedId !== 'new'
                      const preview = notePreview(note)
                      return (
                        <li key={note.id}>
                          <button
                            type="button"
                            onClick={() => guardedSelect(note.id)}
                            className={`w-full rounded-control px-3 py-2.5 text-left transition-colors ${focus} ${
                              isSelected ? 'bg-mango-wash' : 'hover:bg-canvas'
                            }`}
                          >
                            <p className="truncate text-sm font-semibold text-ink">
                              {noteHeading(note)}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                              <span className="shrink-0 tabular-nums">
                                {formatDate(note.day ?? note.updated_at)}
                              </span>
                              {preview && <span className="truncate">{preview}</span>}
                            </p>
                            {(note.projectName || note.clientName) && (
                              <p className="mt-1 truncate text-[11px] font-medium text-sprout-deep">
                                {[note.projectName, note.clientName].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pane 3: Live note editor */}
      <div className={mobileView === 'list' ? 'hidden lg:block' : 'block'}>
        <NoteEditorPane
          key={activeNote?.id ?? `new:${folderProjectId || folderClientId || newNoteFolderId || 'all'}`}
          note={activeNote}
          defaultProjectId={folderProjectId}
          defaultClientId={folderClientId}
          defaultFolderId={newNoteFolderId}
          saveAction={saveAction}
          deleteAction={deleteAction}
          summarizeAction={summarizeAction}
          projects={projects}
          clients={clients}
          folders={folders}
          showSidebar={showSidebar}
          onToggleSidebar={() => setShowSidebar((v) => !v)}
          onBackMobile={() => setMobileView('list')}
          onDeleted={() => {
            dirtyRef.current = false
            setSelectedId('new')
            setMobileView('list')
          }}
          onDirtyChange={(dirty) => {
            dirtyRef.current = dirty
          }}
          onSaved={handleNoteSaved}
        />
      </div>
      <ConfirmDialog
        open={pendingSelectId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSelectId(null)
        }}
        title="Discard unsaved changes?"
        message="Discard unsaved changes to this note? Edits since the last autosave will be lost."
        confirmLabel="Discard"
        tone="destructive"
        onConfirm={() => {
          const next = pendingSelectId
          setPendingSelectId(null)
          if (next !== null) {
            dirtyRef.current = false
            setSelectedId(next)
            setMobileView('editor')
          }
        }}
      />
    </div>
  )
}
