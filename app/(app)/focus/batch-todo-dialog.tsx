'use client'

import { useActionState, useCallback, useEffect, useMemo, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { Field } from '@/components/ui/field'
import { SubmitButton } from '@/components/ui/submit-button'
import { formatDate } from '@/lib/format'
import { alertError, btnMango, btnSecondary, focus, input } from '@/lib/ui'
import { addDeliverablesToDate } from './actions'

export type DeliverableOption = {
  id: string
  title: string
  projectId: string
  projectName: string
  /** Phase title, or the project name when the task has no phase — prefixes the to-do title. */
  contextLabel: string
  dueDate: string | null
  kind: 'task' | 'subtask'
}

function BatchDeliverablesForm({
  deliverables,
  defaultDate,
  onSuccess,
}: {
  deliverables: DeliverableOption[]
  defaultDate: string
  onSuccess: () => void
}) {
  const [state, formAction, pending] = useActionState(addDeliverablesToDate, {})
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (state.ok) onSuccess()
  }, [state.ok, onSuccess])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return deliverables
    return deliverables.filter(
      (d) =>
        d.title.toLowerCase().includes(needle) ||
        d.projectName.toLowerCase().includes(needle),
    )
  }, [deliverables, query])

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const item of filtered) next.add(item.id)
      return next
    })
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  const payload = useMemo(
    () =>
      deliverables
        .filter((d) => selectedIds.has(d.id))
        .map((d) => ({ title: `${d.contextLabel} · ${d.title}`, projectId: d.projectId })),
    [deliverables, selectedIds],
  )

  if (deliverables.length === 0) {
    return (
      <p className="rounded-control border border-line bg-canvas p-5 text-center text-sm text-ink-3">
        No unfinished project deliverables yet. Add tasks inside a project and they will show up here.
      </p>
    )
  }

  return (
    <form action={formAction} aria-busy={pending} className="space-y-4">
      <input type="hidden" name="items" value={JSON.stringify(payload)} />

      <Field label="Schedule for" htmlFor="batch_due_date">
        <input
          id="batch_due_date"
          type="date"
          name="due_date"
          defaultValue={defaultDate}
          disabled={pending}
          className={input}
        />
      </Field>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-small font-medium text-ink-2">
            Deliverables ({selectedIds.size} selected)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAllVisible}
              disabled={pending || filtered.length === 0}
              className={`rounded-chip px-2 py-0.5 text-xs font-semibold text-sprout-deep transition-colors hover:bg-sprout-wash disabled:opacity-50 ${focus}`}
            >
              Select all
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                disabled={pending}
                className={`rounded-chip px-2 py-0.5 text-xs font-semibold text-ink-3 transition-colors hover:bg-canvas hover:text-ink ${focus}`}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {deliverables.length > 5 && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by task or project…"
            aria-label="Filter deliverables"
            className={`${input} py-1.5! text-sm`}
          />
        )}

        <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-control border border-line bg-canvas/40">
          {filtered.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-ink-3">
              No deliverables match &ldquo;{query.trim()}&rdquo;.
            </li>
          ) : (
            filtered.map((item) => {
              const checked = selectedIds.has(item.id)
              return (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 transition-colors hover:bg-panel">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(item.id)}
                      disabled={pending}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-sprout"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">{item.title}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                        <span className="rounded-chip bg-panel px-1.5 py-0.5 font-medium text-ink-2 ring-1 ring-line">
                          {item.contextLabel}
                        </span>
                        <span className="rounded-chip bg-panel px-1.5 py-0.5 font-medium text-ink-2 ring-1 ring-line">
                          {item.projectName}
                        </span>
                        {item.dueDate && <span>Due {formatDate(item.dueDate)}</span>}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })
          )}
        </ul>
      </div>

      {state.error && (
        <p role="alert" className={alertError}>
          {state.error}
        </p>
      )}

      <SubmitButton
        pendingText="Adding…"
        className={`${btnMango} w-full`}
      >
        {selectedIds.size === 0
          ? 'Select deliverables to add'
          : selectedIds.size === 1
            ? 'Add 1 task'
            : `Add ${selectedIds.size} tasks`}
      </SubmitButton>
    </form>
  )
}

export function BatchTodoDialog({
  deliverables,
  defaultDate,
}: {
  deliverables: DeliverableOption[]
  defaultDate: string
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`shrink-0 ${btnSecondary} px-2.5! py-1! text-xs ${focus}`}
      >
        + Add multiple tasks
      </button>

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Add multiple tasks"
        description={`Pick project deliverables to schedule for ${formatDate(defaultDate)}.`}
        size="md"
      >
        {open && (
          <BatchDeliverablesForm
            deliverables={deliverables}
            defaultDate={defaultDate}
            onSuccess={close}
          />
        )}
      </Modal>
    </>
  )
}
