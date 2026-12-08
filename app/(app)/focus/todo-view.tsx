'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ActionButton } from '@/components/ui/action-button'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { display } from '@/lib/fonts'
import { card, focus } from '@/lib/ui'
import type { FormState } from '@/lib/validation'
import { TodoItem, type TodoItemData } from './todo-item'

type TodoAction = (state: FormState, formData: FormData) => Promise<FormState>

function BoardCard({
  todo,
  dayLabel,
  toggleAction,
  deleteAction,
}: {
  todo: TodoItemData
  dayLabel: string
  toggleAction: TodoAction
  deleteAction: TodoAction
}) {
  const done = Boolean(todo.completed_at)
  const [armed, setArmed] = useState(false)

  return (
    <li
      className={`${card} p-3.5 transition-[box-shadow,border-color] hover:border-line-strong hover:shadow-raised`}
      onClick={() => setArmed(!done)}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <ActionButton
            action={toggleAction}
            id={todo.id}
            pendingText="…"
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-xs leading-none transition-colors ${
              done
                ? 'border-sprout bg-sprout text-white'
                : 'border-ink-4 text-transparent hover:border-sprout'
            }`}
          >
            <span className="sr-only">{done ? 'Mark as not done' : 'Mark as done'}</span>
            <span
              className={armed && done ? 'animate-pop' : undefined}
              onAnimationEnd={() => setArmed(false)}
              aria-hidden="true"
            >
              {done ? '✓' : '○'}
            </span>
          </ActionButton>
          <p
            className={`min-w-0 flex-1 text-sm font-semibold leading-snug ${
              done ? 'text-ink-3 line-through' : 'text-ink'
            }`}
          >
            {todo.title}
          </p>
        </div>

        <ConfirmAction
          action={deleteAction}
          id={todo.id}
          confirmLabel="Delete"
          message="Delete this to-do?"
          className="shrink-0 rounded-control p-1 text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger"
        >
          <span className="sr-only">Delete</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          </svg>
        </ConfirmAction>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-7.5 text-xs text-ink-3">
        <span>{dayLabel}</span>
        {todo.project && (
          <Link
            href={`/projects/${todo.project.id}`}
            className={`rounded-chip border border-line bg-canvas px-2 py-0.5 font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink ${focus}`}
          >
            {todo.project.name}
          </Link>
        )}
      </div>
    </li>
  )
}

export function TodoView({
  dayLabel,
  todos,
  doneCount,
  totalCount,
  toggleAction,
  deleteAction,
}: {
  dayLabel: string
  todos: TodoItemData[]
  doneCount: number
  totalCount: number
  toggleAction: TodoAction
  deleteAction: TodoAction
}) {
  const [mode, setMode] = useState<'list' | 'board'>('list')

  const pendingTodos = todos.filter((t) => !t.completed_at)
  const completedTodos = todos.filter((t) => Boolean(t.completed_at))

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className={`${display.className} text-base font-bold tracking-tight`}>
            To-dos on {dayLabel}
          </h2>
          <span className="rounded-full bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sprout-deep">
            {doneCount}/{totalCount}
          </span>
        </div>

        <div
          role="group"
          aria-label="To-do view"
          className="inline-flex rounded-control border border-line bg-panel p-0.5 shadow-2xs"
        >
          <button
            type="button"
            onClick={() => setMode('list')}
            aria-pressed={mode === 'list'}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
              mode === 'list' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="8" x2="21" y1="6" y2="6" />
              <line x1="8" x2="21" y1="12" y2="12" />
              <line x1="8" x2="21" y1="18" y2="18" />
              <line x1="3" x2="3.01" y1="6" y2="6" />
              <line x1="3" x2="3.01" y1="12" y2="12" />
              <line x1="3" x2="3.01" y1="18" y2="18" />
            </svg>
            List
          </button>
          <button
            type="button"
            onClick={() => setMode('board')}
            aria-pressed={mode === 'board'}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
              mode === 'board' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect width="7" height="14" x="3" y="5" rx="1" />
              <rect width="7" height="9" x="14" y="5" rx="1" />
            </svg>
            Board
          </button>
        </div>
      </div>

      {todos.length === 0 ? (
        <div className={`${card} mt-3 px-5 py-8 text-center text-sm text-ink-3`}>
          Nothing scheduled for this day. Add your first to-do beside the list.
        </div>
      ) : mode === 'list' ? (
        <ul className={`${card} mt-3 divide-y divide-line overflow-hidden`}>
          {todos.map((todo) => (
            <TodoItem key={todo.id} todo={todo} toggleAction={toggleAction} deleteAction={deleteAction} />
          ))}
        </ul>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="rounded-panel border border-line bg-canvas/70 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-chip bg-mango-wash px-2.5 py-0.5 text-xs font-semibold text-mango-deep">
                To do
              </span>
              <span className="text-xs font-semibold tabular-nums text-ink-3">
                {pendingTodos.length}
              </span>
            </div>
            {pendingTodos.length === 0 ? (
              <p className="rounded-control border border-dashed border-line px-3 py-6 text-center text-xs text-ink-3">
                All caught up.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {pendingTodos.map((todo) => (
                  <BoardCard
                    key={todo.id}
                    todo={todo}
                    dayLabel={dayLabel}
                    toggleAction={toggleAction}
                    deleteAction={deleteAction}
                  />
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-panel border border-line bg-canvas/70 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-chip bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold text-sprout-deep">
                Done
              </span>
              <span className="text-xs font-semibold tabular-nums text-ink-3">
                {completedTodos.length}
              </span>
            </div>
            {completedTodos.length === 0 ? (
              <p className="rounded-control border border-dashed border-line px-3 py-6 text-center text-xs text-ink-3">
                Nothing completed yet.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {completedTodos.map((todo) => (
                  <BoardCard
                    key={todo.id}
                    todo={todo}
                    dayLabel={dayLabel}
                    toggleAction={toggleAction}
                    deleteAction={deleteAction}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
