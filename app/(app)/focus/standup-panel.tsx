'use client'

import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { formatDate } from '@/lib/format'
import { alertError, btnDanger, btnSecondary, card, focus, input, label as labelCls } from '@/lib/ui'
import type { FormState } from '@/lib/validation'
import type { StandupSaveState } from './actions'

export type StandupEntry = {
  id: string
  day: string
  yesterday: string | null
  today_plan: string | null
  blockers: string | null
}

type StandupSaveAction = (state: StandupSaveState, formData: FormData) => Promise<StandupSaveState>
type StandupDeleteAction = (state: FormState, formData: FormData) => Promise<FormState>

const AUTOSAVE_MS = 800

const FIELDS = [
  { key: 'yesterday', label: 'Yesterday', placeholder: 'What did you get done?' },
  { key: 'today_plan', label: 'Today', placeholder: "What's the plan for today?" },
  { key: 'blockers', label: 'Blockers', placeholder: "What's in the way?" },
] as const

type FieldKey = (typeof FIELDS)[number]['key']
type FieldValues = Record<FieldKey, string>

function valuesOf(entry: StandupEntry | null): FieldValues {
  return {
    yesterday: entry?.yesterday ?? '',
    today_plan: entry?.today_plan ?? '',
    blockers: entry?.blockers ?? '',
  }
}

export function StandupPanel({
  today,
  initialDay,
  entries,
  saveAction,
  deleteAction,
}: {
  today: string
  initialDay?: string
  entries: StandupEntry[]
  saveAction: StandupSaveAction
  deleteAction: StandupDeleteAction
}) {
  // Saves are silent (no route revalidation), so the panel merges results into
  // its own copy; fresh server props win whenever they do arrive.
  const [items, setItems] = useState(entries)
  const [prevEntries, setPrevEntries] = useState(entries)
  if (prevEntries !== entries) {
    setPrevEntries(entries)
    setItems(entries)
  }

  const startDay = initialDay ?? today
  const [editDay, setEditDay] = useState(startDay)
  const editingEntry = items.find((entry) => entry.day === editDay) ?? null
  const [fields, setFields] = useState<FieldValues>(() => valuesOf(items.find((e) => e.day === startDay) ?? null))
  const [baseline, setBaseline] = useState<FieldValues>(() => valuesOf(items.find((e) => e.day === startDay) ?? null))
  const dirtyRef = useRef(false)
  const lastAttemptedRef = useRef<string | null>(null)

  const [state, formAction, pending] = useActionState(
    async (prev: StandupSaveState, formData: FormData) => {
      const result = await saveAction(prev, formData)
      if (result.ok) {
        const savedDay = String(formData.get('day') ?? editDay)
        const row: StandupEntry = {
          id: result.standupId ?? editingEntry?.id ?? '',
          day: savedDay,
          yesterday: String(formData.get('yesterday') ?? '') || null,
          today_plan: String(formData.get('today_plan') ?? '') || null,
          blockers: String(formData.get('blockers') ?? '') || null,
        }
        setBaseline({
          yesterday: row.yesterday ?? '',
          today_plan: row.today_plan ?? '',
          blockers: row.blockers ?? '',
        })
        setItems((prevItems) =>
          [row, ...prevItems.filter((entry) => entry.day !== savedDay)].sort((a, b) =>
            b.day.localeCompare(a.day),
          ),
        )
      }
      return result
    },
    {},
  )

  const hasContent = FIELDS.some((field) => fields[field.key].trim().length > 0)
  const dirty = FIELDS.some((field) => fields[field.key] !== baseline[field.key])

  useEffect(() => {
    dirtyRef.current = hasContent && dirty
  }, [hasContent, dirty])

  // Debounced autosave — one upsert per (user, day), so retries are safe.
  useEffect(() => {
    if (!hasContent || !dirty || pending) return
    const snapshot = JSON.stringify([editDay, fields.yesterday, fields.today_plan, fields.blockers])
    if (snapshot === lastAttemptedRef.current) return

    const timer = setTimeout(() => {
      lastAttemptedRef.current = snapshot
      const formData = new FormData()
      formData.set('day', editDay)
      for (const field of FIELDS) formData.set(field.key, fields[field.key])
      startTransition(() => formAction(formData))
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [hasContent, dirty, pending, editDay, fields, formAction])

  function loadEntry(entry: StandupEntry | null) {
    const day = entry?.day ?? today
    if (day === editDay) return
    if (dirtyRef.current && !window.confirm('Discard unsaved changes to this stand-up? Edits since the last autosave will be lost.')) return
    dirtyRef.current = false
    lastAttemptedRef.current = null
    const values = valuesOf(entry)
    setEditDay(day)
    setFields(values)
    setBaseline(values)
  }

  const pastEntries = items.filter((entry) => entry.day !== editDay)
  const statusText = pending
    ? 'Saving…'
    : dirty && hasContent
      ? 'Unsaved changes'
      : hasContent
        ? 'Saved'
        : 'No stand-up yet'

  return (
    <div className="space-y-6">
      <section className={`${card} overflow-hidden`}>
        <div className="h-1 bg-sprout" aria-hidden="true" />
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-base font-bold tracking-tight text-ink">
                {editDay === today ? "Today's Stand-Up" : `Stand-Up · ${formatDate(editDay)}`}
              </h2>
              <p className="mt-0.5 text-xs text-ink-3">Saves automatically as you write.</p>
            </div>
            <div className="flex items-center gap-2">
              {editDay !== today && (
                <button
                  type="button"
                  onClick={() => loadEntry(null)}
                  className={`rounded-control px-2.5 py-1 text-xs font-semibold text-ink-2 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
                >
                  Back to today
                </button>
              )}
              {editingEntry?.id && (
                <ConfirmAction
                  action={deleteAction}
                  id={editingEntry.id}
                  confirmLabel="Delete"
                  message="Delete this stand-up? It's permanently removed from your stand-up history — this can't be undone."
                  className={`${btnDanger} px-2.5! py-1! text-xs`}
                >
                  Delete
                </ConfirmAction>
              )}
              <span
                role="status"
                aria-live="polite"
                className={`text-[11px] font-semibold ${
                  pending ? 'text-ink-3' : dirty && hasContent ? 'text-mango-deep' : hasContent ? 'text-sprout-deep' : 'text-ink-3'
                }`}
              >
                {statusText}
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            {FIELDS.map((field) => (
              <div key={field.key}>
                <label htmlFor={`standup_${field.key}`} className={labelCls}>
                  {field.label}
                </label>
                <textarea
                  id={`standup_${field.key}`}
                  value={fields[field.key]}
                  onChange={(event) =>
                    setFields((prev) => ({ ...prev, [field.key]: event.target.value }))
                  }
                  rows={3}
                  maxLength={4000}
                  placeholder={field.placeholder}
                  className={`${input} mt-1.5 resize-y`}
                />
              </div>
            ))}
          </div>

          {state.error && (
            <p role="alert" className={`${alertError} mt-3`}>
              {state.error}
            </p>
          )}
        </div>
      </section>

      {pastEntries.length > 0 && (
        <section>
          <h2 className="text-base font-bold tracking-tight text-ink">Previous stand-ups</h2>
          <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
            {pastEntries.map((entry) => (
              <li key={entry.day} className="px-5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{formatDate(entry.day)}</p>
                    <dl className="mt-1.5 space-y-1 text-xs text-ink-2">
                      {entry.yesterday && (
                        <div>
                          <dt className="inline font-semibold text-ink-3">Yesterday: </dt>
                          <dd className="inline whitespace-pre-wrap">{entry.yesterday}</dd>
                        </div>
                      )}
                      {entry.today_plan && (
                        <div>
                          <dt className="inline font-semibold text-ink-3">Today: </dt>
                          <dd className="inline whitespace-pre-wrap">{entry.today_plan}</dd>
                        </div>
                      )}
                      {entry.blockers && (
                        <div>
                          <dt className="inline font-semibold text-ink-3">Blockers: </dt>
                          <dd className="inline whitespace-pre-wrap">{entry.blockers}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadEntry(entry)}
                    className={`${btnSecondary} shrink-0 px-2.5! py-1! text-xs ${focus}`}
                  >
                    Edit
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
