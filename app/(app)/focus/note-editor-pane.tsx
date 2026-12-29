'use client'

import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HeaderMenu } from '@/components/ui/header-menu'
import { formatDate } from '@/lib/format'
import { alertError, btnDanger, btnSecondary, focus, menuItem } from '@/lib/ui'
import type { NoteData } from './note-card'
import type { NoteSaveState } from './actions'
import { noteHtmlFromText } from '@/lib/note-html'
import type { NoteAction, NoteSaveAction, NoteSummaryAction } from './note-utils'

const AUTOSAVE_MS = 800

const TOOL_BUTTON = `inline-flex h-8 items-center justify-center rounded-control px-2 text-xs font-semibold text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`

export function NoteEditorPane({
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

