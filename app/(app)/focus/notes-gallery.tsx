'use client'

import { startTransition, useActionState, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HeaderMenu } from '@/components/ui/header-menu'
import { SubmitButton } from '@/components/ui/submit-button'
import { formatDate } from '@/lib/format'
import { alertError, btnDanger, btnSecondary, card, focus, input, menuItem } from '@/lib/ui'
import type { FormState } from '@/lib/validation'
import type { NoteSaveState, NoteSummaryState } from './actions'
import type { NoteData } from './note-card'
import { noteHtmlFromText } from '@/lib/note-html'

type NoteAction = (state: FormState, formData: FormData) => Promise<FormState>
type NoteSaveAction = (state: NoteSaveState, formData: FormData) => Promise<NoteSaveState>
type NoteSummaryAction = (state: NoteSummaryState, formData: FormData) => Promise<NoteSummaryState>

const AUTOSAVE_MS = 800

const TOOL_BUTTON = `inline-flex h-8 items-center justify-center rounded-control px-2 text-xs font-semibold text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`

type FolderFilter =
  | { kind: 'all' }
  | { kind: 'dated' }
  | { kind: 'folder'; id: string; label: string }
  | { kind: 'project'; id: string; label: string }
  | { kind: 'client'; id: string; label: string }

function noteHeading(note: NoteData): string {
  const firstLine = note.body.split('\n').find((line) => line.trim())?.trim() ?? ''
  return note.title?.trim() || firstLine || 'Untitled'
}

function notePreview(note: NoteData): string {
  if (note.title?.trim()) return note.body.replace(/\s+/g, ' ').trim()
  const lines = note.body.split('\n').slice(1).join(' ').replace(/\s+/g, ' ').trim()
  return lines
}

function groupLabel(updatedAt: string, nowMs: number): string {
  const date = new Date(updatedAt)
  if (Number.isNaN(date.getTime())) return 'Earlier'

  const diffDays = Math.floor((nowMs - date.getTime()) / 86_400_000)
  if (diffDays <= 0) return 'Today'
  if (diffDays <= 7) return 'Previous 7 Days'
  if (diffDays <= 30) return 'Previous 30 Days'

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  }).format(date)
}

function groupNotesByTime(notes: NoteData[], nowMs: number): { label: string; items: NoteData[] }[] {
  const groups: { label: string; items: NoteData[] }[] = []
  const byLabel = new Map<string, NoteData[]>()

  for (const note of notes) {
    const label = groupLabel(note.updated_at, nowMs)
    let list = byLabel.get(label)
    if (!list) {
      list = []
      byLabel.set(label, list)
      groups.push({ label, items: list })
    }
    list.push(note)
  }

  return groups
}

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

function NoteEditorPane({
  note,
  defaultProjectId,
  defaultClientId,
  defaultFolderId,
  saveAction,
  deleteAction,
  summarizeAction,
  projects,
  clients,
  folders,
  showSidebar,
  onToggleSidebar,
  onBackMobile,
  onDeleted,
  onDirtyChange,
  onSaved,
}: {
  note: NoteData | null
  defaultProjectId: string
  defaultClientId: string
  defaultFolderId: string
  saveAction: NoteSaveAction
  deleteAction: NoteAction
  summarizeAction?: NoteSummaryAction
  projects: { id: string; name: string }[]
  clients: { id: string; name: string }[]
  folders: { id: string; name: string }[]
  showSidebar: boolean
  onToggleSidebar: () => void
  onBackMobile: () => void
  onDeleted: () => void
  onDirtyChange: (dirty: boolean) => void
  onSaved: (saved: {
    id: string | null
    title: string
    body: string
    bodyHtml: string
    day: string | null
    projectId: string
    clientId: string
    folderId: string
  }) => void
}) {
  const [title, setTitle] = useState(note?.title ?? '')
  const [body, setBody] = useState(note?.body ?? '')
  // The editor is uncontrolled: this HTML seeds it once, then the DOM owns the
  // content so the caret does not jump on every keystroke.
  const [initialHtml] = useState(() => note?.body_html ?? noteHtmlFromText(note?.body ?? ''))
  const [bodyHtml, setBodyHtml] = useState(initialHtml)
  // A note started from a project/client folder opens already linked to it.
  const initialProjectId = note?.project_id ?? defaultProjectId
  const initialClientId = note?.client_id ?? defaultClientId
  const initialFolderId = note?.folder_id ?? defaultFolderId
  const [projectId, setProjectId] = useState(initialProjectId)
  const [clientId, setClientId] = useState(initialClientId)
  const [folderId, setFolderId] = useState(initialFolderId)
  // For a brand-new note the id only exists after the first autosave lands;
  // until then `noteId` is null and saves insert instead of update.
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null)
  const [baseline, setBaseline] = useState(() => ({
    title: note?.title ?? '',
    body: note?.body ?? '',
    bodyHtml: initialHtml,
    projectId: initialProjectId,
    clientId: initialClientId,
    folderId: initialFolderId,
  }))
  const bodyRef = useRef<HTMLDivElement>(null)
  const lastAttemptedRef = useRef<string | null>(null)
  const [summary, setSummary] = useState<string | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [summaryCopied, setSummaryCopied] = useState(false)
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false)
  const [summaryPending, startSummary] = useTransition()

  const [state, formAction, pending] = useActionState(
    async (prev: NoteSaveState, formData: FormData) => {
      const result = await saveAction(prev, formData)
      if (result.ok) {
        if (result.noteId) setNoteId(result.noteId)
        // Snapshot what was actually submitted — fields may have moved on
        // while the request was in flight, and those edits stay "dirty".
        setBaseline({
          title: String(formData.get('title') ?? ''),
          body: String(formData.get('body') ?? ''),
          bodyHtml: String(formData.get('body_html') ?? ''),
          projectId: String(formData.get('project_id') ?? ''),
          clientId: String(formData.get('client_id') ?? ''),
          folderId: String(formData.get('folder_id') ?? ''),
        })
        onSaved({
          id: result.noteId ?? null,
          title: String(formData.get('title') ?? ''),
          body: String(formData.get('body') ?? ''),
          bodyHtml: String(formData.get('body_html') ?? ''),
          day: result.day ?? null,
          projectId: String(formData.get('project_id') ?? ''),
          clientId: String(formData.get('client_id') ?? ''),
          folderId: String(formData.get('folder_id') ?? ''),
        })
      }
      return result
    },
    {},
  )

  const hasContent = body.trim().length > 0
  const dirty =
    title !== baseline.title ||
    body !== baseline.body ||
    bodyHtml !== baseline.bodyHtml ||
    projectId !== baseline.projectId ||
    clientId !== baseline.clientId ||
    folderId !== baseline.folderId

  // Report unsaved edits so the parent can confirm before switching notes —
  // the editor remounts on selection change and would drop them silently.
  useEffect(() => {
    onDirtyChange(hasContent && dirty)
  }, [hasContent, dirty, onDirtyChange])

  // Debounced autosave: only runs when the note has body content AND something
  // changed since the last saved/attempted snapshot.
  useEffect(() => {
    if (!hasContent || !dirty || pending) return
    const snapshot = JSON.stringify([title, body, bodyHtml, projectId, clientId, folderId])
    if (snapshot === lastAttemptedRef.current) return

    const timer = setTimeout(() => {
      lastAttemptedRef.current = snapshot
      const formData = new FormData()
      if (noteId) formData.set('id', noteId)
      formData.set('title', title)
      formData.set('body', body)
      formData.set('body_html', bodyHtml)
      formData.set('project_id', projectId)
      formData.set('client_id', clientId)
      formData.set('folder_id', folderId)
      // Dispatch in a transition so useActionState's isPending stays accurate.
      startTransition(() => formAction(formData))
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [hasContent, dirty, pending, noteId, title, body, bodyHtml, projectId, clientId, folderId, formAction])

  // Pull the editable DOM back into state after any change (typing, toolbar,
  // paste). `body` is the plain-text copy used by previews and search.
  function syncBody() {
    const el = bodyRef.current
    if (!el) return
    setBody(el.innerText.replace(/\u00a0/g, ' '))
    setBodyHtml(el.innerHTML)
  }

  function runCommand(command: string) {
    bodyRef.current?.focus()
    // Force tag output (<b>, <i>, <u>) instead of inline styles so the stored
    // HTML stays in the sanitizer's allowlist.
    document.execCommand('styleWithCSS', false, 'false')
    document.execCommand(command)
    syncBody()
  }

  // Paste as plain text: keeps Word/website markup and scripts out of the note.
  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    document.execCommand('insertText', false, text)
    syncBody()
  }

  function runSummarize() {
    if (!summarizeAction || summaryPending) return
    setSummary(null)
    setSummaryError(null)
    const formData = new FormData()
    formData.set('title', title)
    formData.set('body', body)
    startSummary(async () => {
      const result = await summarizeAction({}, formData)
      if (result.ok && result.summary) {
        setSummary(result.summary)
      } else {
        setSummaryError(result.error ?? 'Could not summarize the note.')
      }
    })
  }

  async function copySummary() {
    if (!summary) return
    try {
      await navigator.clipboard.writeText(summary)
      setSummaryCopied(true)
      setTimeout(() => setSummaryCopied(false), 2000)
    } catch {
      setSummaryCopied(false)
    }
  }

  function applySummaryReplace() {
    if (!summary) return
    const el = bodyRef.current
    const html = noteHtmlFromText(summary)
    if (el) el.innerHTML = html
    syncBody()
  }

  return (
    <div className="flex min-h-[540px] flex-col bg-panel">
      {/* Top editor toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onBackMobile}
            className={`inline-flex items-center gap-1 rounded-control px-2 py-1.5 text-xs font-semibold text-ink-2 hover:bg-canvas hover:text-ink lg:hidden ${focus}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            Notes
          </button>

          <button
            type="button"
            onClick={onToggleSidebar}
            title={showSidebar ? 'Hide folders' : 'Show folders'}
            aria-label={showSidebar ? 'Hide folders' : 'Show folders'}
            className={`hidden h-8 w-8 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-canvas hover:text-ink lg:inline-flex ${focus}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect width="18" height="18" x="3" y="3" rx="2" />
              <path d="M9 3v18" />
            </svg>
          </button>

          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('bold')}
            title="Bold"
            aria-label="Bold"
            className={TOOL_BUTTON}
          >
            <span className="font-bold">B</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('italic')}
            title="Italic"
            aria-label="Italic"
            className={TOOL_BUTTON}
          >
            <span className="italic">I</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('underline')}
            title="Underline"
            aria-label="Underline"
            className={TOOL_BUTTON}
          >
            <span className="underline">U</span>
          </button>

          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('insertUnorderedList')}
            title="Bulleted list"
            aria-label="Toggle bulleted list"
            className={`inline-flex h-8 items-center gap-1 rounded-control px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="8" x2="21" y1="6" y2="6" />
              <line x1="8" x2="21" y1="12" y2="12" />
              <line x1="8" x2="21" y1="18" y2="18" />
              <line x1="3" x2="3.01" y1="6" y2="6" />
              <line x1="3" x2="3.01" y1="12" y2="12" />
              <line x1="3" x2="3.01" y1="18" y2="18" />
            </svg>
            <span className="hidden sm:inline">List</span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('insertOrderedList')}
            title="Numbered list"
            aria-label="Toggle numbered list"
            className={`inline-flex h-8 items-center gap-1 rounded-control px-2 text-xs font-medium text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="10" x2="21" y1="6" y2="6" />
              <line x1="10" x2="21" y1="12" y2="12" />
              <line x1="10" x2="21" y1="18" y2="18" />
              <path d="M4 6h1v4" />
              <path d="M4 10h2" />
              <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
            </svg>
            <span className="hidden sm:inline">Numbered</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {noteId && (
            <HeaderMenu
              label="Export"
              ariaLabel="Export note"
              buttonClassName={`${btnSecondary} px-2.5! py-1! text-xs`}
            >
              <Link href={`/focus/notes/export?format=txt&id=${noteId}`} className={menuItem}>
                TXT
              </Link>
              <Link href={`/focus/notes/export?format=pdf&id=${noteId}`} className={menuItem}>
                PDF
              </Link>
              <Link href={`/focus/notes/export?format=docx&id=${noteId}`} className={menuItem}>
                DOCX
              </Link>
            </HeaderMenu>
          )}
          {summarizeAction && (
            <button
              type="button"
              onClick={runSummarize}
              disabled={!body.trim() || summaryPending}
              title="Summarize this note with AI"
              className={`${btnSecondary} px-2.5! py-1! text-xs ${focus} disabled:opacity-50`}
            >
              {summaryPending ? 'Summarizing…' : 'Summarize'}
            </button>
          )}
          {noteId && (
            <ConfirmAction
              action={async (prev, fd) => {
                const res = await deleteAction(prev, fd)
                if (res.ok) onDeleted()
                return res
              }}
              id={noteId}
              confirmLabel="Delete"
              message="Delete this note? It's permanently removed from your notes — this can't be undone."
              className={`${btnDanger} px-2.5! py-1! text-xs`}
            >
              Delete
            </ConfirmAction>
          )}
          <span
            role="status"
            aria-live="polite"
            className={`text-[11px] font-semibold ${
              pending || (state.error && hasContent) || (!hasContent && !noteId)
                ? 'text-ink-3'
                : dirty && hasContent
                  ? 'text-mango-deep'
                  : 'text-sprout-deep'
            }`}
          >
            {pending
              ? 'Saving…'
              : state.error && hasContent
                ? 'Save failed'
                : dirty && hasContent
                  ? 'Unsaved changes'
                  : noteId
                    ? 'Saved'
                    : 'New note'}
          </span>
        </div>
      </div>

      {/* Editor body */}
      <form
        id="notes-pane-editor"
        action={formAction}
        aria-busy={pending}
        className="flex flex-1 flex-col px-6 py-4"
      >
        {noteId && <input type="hidden" name="id" value={noteId} />}

        <p className="text-center text-xs font-medium text-ink-3">
          {note ? `Updated ${formatDate(note.updated_at)}` : 'New note'}
        </p>

        <input
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="Title"
          aria-label="Note title"
          className="mt-3 w-full bg-transparent text-xl font-bold tracking-tight text-ink placeholder:text-ink-4 focus:outline-none"
        />

        {/* Compact metadata strip */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {projects.length > 0 && (
            <select
              name="project_id"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              aria-label="Project"
              className="rounded-chip bg-canvas px-2 py-1 text-xs font-medium text-ink-2 focus:outline-none"
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Project: {p.name}
                </option>
              ))}
            </select>
          )}

          {clients.length > 0 && (
            <select
              name="client_id"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              aria-label="Client"
              className="rounded-chip bg-canvas px-2 py-1 text-xs font-medium text-ink-2 focus:outline-none"
            >
              <option value="">No client</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  Client: {c.name}
                </option>
              ))}
            </select>
          )}

          {folders.length > 0 && (
            <select
              name="folder_id"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              aria-label="Folder"
              className="rounded-chip bg-canvas px-2 py-1 text-xs font-medium text-ink-2 focus:outline-none"
            >
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  Folder: {f.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="relative mt-4 flex flex-1 flex-col">
          {!body.trim() && (
            <p className="pointer-events-none absolute inset-x-0 top-0 text-sm text-ink-4">
              Start writing… (use the toolbar for bold, italics, and lists)
            </p>
          )}
          <div
            ref={bodyRef}
            contentEditable
            role="textbox"
            aria-multiline="true"
            aria-label="Note body"
            onInput={syncBody}
            onPaste={handlePaste}
            dangerouslySetInnerHTML={{ __html: initialHtml }}
            className="min-h-[340px] w-full flex-1 text-sm leading-relaxed text-ink focus:outline-none [&_b]:font-bold [&_strong]:font-bold [&_i]:italic [&_em]:italic [&_u]:underline [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:my-0.5"
          />
        </div>

        {/* Editable divs are not form fields; keep the form-submit path working. */}
        <input type="hidden" name="body" value={body} />
        <input type="hidden" name="body_html" value={bodyHtml} />

        {summaryError && (
          <p role="alert" className={`${alertError} mt-3`}>
            {summaryError}
          </p>
        )}

        {summary && (
          <div className="mt-4 rounded-control border border-line bg-canvas p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold tracking-wide text-ink-3 uppercase">AI summary</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={copySummary}
                  className={`${btnSecondary} px-2! py-0.5! text-[11px] ${focus}`}
                >
                  {summaryCopied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReplaceOpen(true)}
                  className={`${btnSecondary} px-2! py-0.5! text-[11px] ${focus}`}
                >
                  Replace note
                </button>
                <button
                  type="button"
                  onClick={() => setSummary(null)}
                  aria-label="Dismiss summary"
                  className={`rounded-control px-1.5 py-0.5 text-xs text-ink-3 transition-colors hover:bg-panel hover:text-ink ${focus}`}
                >
                  ×
                </button>
              </div>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{summary}</p>
          </div>
        )}

        {state.error && (
          <p role="alert" className={`${alertError} mt-3`}>
            {state.error}
          </p>
        )}
      </form>
      <ConfirmDialog
        open={confirmReplaceOpen}
        onOpenChange={setConfirmReplaceOpen}
        title="Replace note body?"
        message="Replace the note body with this AI summary? Your current text will be overwritten."
        confirmLabel="Replace"
        tone="confirm"
        onConfirm={() => {
          setConfirmReplaceOpen(false)
          applySummaryReplace()
        }}
      />
    </div>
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
