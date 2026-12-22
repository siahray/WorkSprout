'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { Field } from '@/components/ui/field'
import { HeaderMenu } from '@/components/ui/header-menu'
import { SubmitButton } from '@/components/ui/submit-button'
import type { FormState } from '@/lib/validation'
import { alertError, focus, input, label as labelCls, menuItem } from '@/lib/ui'
import { formatDate } from '@/lib/format'

export type NoteData = {
  id: string
  title: string | null
  body: string
  body_html: string | null
  day: string | null
  project_id: string | null
  client_id: string | null
  folder_id?: string | null
  projectName: string | null
  clientName: string | null
  updated_at: string
}

export function NoteCard({
  note,
  updateAction,
  deleteAction,
  projects,
  clients,
}: {
  note: NoteData
  updateAction: (state: FormState, formData: FormData) => Promise<FormState>
  deleteAction: (state: FormState, formData: FormData) => Promise<FormState>
  projects: { id: string; name: string }[]
  clients: { id: string; name: string }[]
}) {
  const [editing, setEditing] = useState(false)
  const [state, formAction, pending] = useActionState(
    async (prev: FormState, formData: FormData) => {
      const result = await updateAction(prev, formData)
      if (result.ok) setEditing(false)
      return result
    },
    {},
  )

  if (editing) {
    return (
      <li className="px-5 py-4">
        <form action={formAction} aria-busy={pending} className="space-y-3">
          <input type="hidden" name="id" value={note.id} />
          <div>
            <label htmlFor={`note_title_${note.id}`} className={labelCls}>
              Title <span className="font-normal text-ink-4">(optional)</span>
            </label>
            <input
              id={`note_title_${note.id}`}
              name="title"
              defaultValue={note.title ?? ''}
              maxLength={200}
              className={`${input} mt-1.5`}
            />
          </div>
          <div>
            <label htmlFor={`note_body_${note.id}`} className={labelCls}>
              Note
            </label>
            <textarea
              id={`note_body_${note.id}`}
              name="body"
              required
              rows={4}
              defaultValue={note.body}
              maxLength={10000}
              className={`${input} mt-1.5 resize-y`}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {projects.length > 0 && (
              <Field label="Project" htmlFor={`note_project_${note.id}`}>
                <select
                  id={`note_project_${note.id}`}
                  name="project_id"
                  defaultValue={note.project_id ?? ''}
                  className={input}
                >
                  <option value="">None</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {clients.length > 0 && (
              <Field label="Client" htmlFor={`note_client_${note.id}`}>
                <select
                  id={`note_client_${note.id}`}
                  name="client_id"
                  defaultValue={note.client_id ?? ''}
                  className={input}
                >
                  <option value="">None</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {state.error && <p className={alertError}>{state.error}</p>}
          <div className="flex items-center gap-2">
            <SubmitButton pendingText="Saving…" className="rounded-control bg-ink px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-ink-deep">
              Save
            </SubmitButton>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className={`rounded-control px-3 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    )
  }

  return (
    <li className="px-5 py-3.5 transition-colors hover:bg-canvas/50">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {note.title && <p className="text-sm font-semibold text-ink">{note.title}</p>}
          <p className={`whitespace-pre-wrap text-sm ${note.title ? 'mt-1 text-ink-2' : 'text-ink'}`}>
            {note.body}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                note.day ? 'bg-sprout-wash text-sprout-deep' : 'bg-canvas text-ink-3'
              }`}
            >
              {note.day ? formatDate(note.day) : 'General'}
            </span>
            {note.projectName && note.project_id && (
              <Link
                href={`/projects/${note.project_id}`}
                className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-2 transition-colors hover:border-sprout/50 hover:text-sprout-deep"
              >
                {note.projectName}
              </Link>
            )}
            {note.clientName && note.client_id && (
              <Link
                href={`/clients/${note.client_id}`}
                className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-2 transition-colors hover:border-sprout/50 hover:text-sprout-deep"
              >
                {note.clientName}
              </Link>
            )}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1">
          <HeaderMenu
            label={
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <path d="m7 10 5 5 5-5" />
                <path d="M12 15V3" />
              </svg>
            }
            ariaLabel="Export note"
            buttonClassName="rounded-control p-1.5 text-ink-4 transition-colors hover:bg-canvas hover:text-ink"
          >
            <Link href={`/focus/notes/export?format=txt&id=${note.id}`} className={menuItem}>
              TXT
            </Link>
            <Link href={`/focus/notes/export?format=pdf&id=${note.id}`} className={menuItem}>
              PDF
            </Link>
            <Link href={`/focus/notes/export?format=docx&id=${note.id}`} className={menuItem}>
              DOCX
            </Link>
          </HeaderMenu>
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label="Edit note"
            className={`rounded-control p-1.5 text-ink-4 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
          </button>
          <ConfirmAction
            action={deleteAction}
            id={note.id}
            confirmLabel="Delete"
            message="Delete this note? It's permanently removed from your notes — this can't be undone."
            className={`rounded-control p-1.5 text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger ${focus}`}
          >
            <span className="sr-only">Delete</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
            </svg>
          </ConfirmAction>
        </span>
      </div>
    </li>
  )
}
