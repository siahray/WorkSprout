import type { FormState } from '@/lib/validation'
import type { NoteSaveState, NoteSummaryState } from './actions'
import type { NoteData } from './note-card'

export type NoteAction = (state: FormState, formData: FormData) => Promise<FormState>
export type NoteSaveAction = (state: NoteSaveState, formData: FormData) => Promise<NoteSaveState>
export type NoteSummaryAction = (state: NoteSummaryState, formData: FormData) => Promise<NoteSummaryState>


export type FolderFilter =
  | { kind: 'all' }
  | { kind: 'dated' }
  | { kind: 'folder'; id: string; label: string }
  | { kind: 'project'; id: string; label: string }
  | { kind: 'client'; id: string; label: string }

export function noteHeading(note: NoteData): string {
  const firstLine = note.body.split('\n').find((line) => line.trim())?.trim() ?? ''
  return note.title?.trim() || firstLine || 'Untitled'
}

export function notePreview(note: NoteData): string {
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

export function groupNotesByTime(notes: NoteData[], nowMs: number): { label: string; items: NoteData[] }[] {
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

