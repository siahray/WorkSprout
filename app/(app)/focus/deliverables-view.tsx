'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { TaskStatusSelect } from '../projects/task-controls'
import { AddToTodayButton } from './add-to-today'
import { display } from '@/lib/fonts'
import { card, focus } from '@/lib/ui'

export type DeliverableBoardItem = {
  id: string
  title: string
  status: string
  projectId: string
  projectName: string
  phaseTitle: string | null
  dueLabel: string | null
  overdue: boolean
}

// Fixed, well-spaced hues keep projects visually distinct; a hash of the
// project id makes each project's marker stable across renders and pages.
const PROJECT_HUES = [150, 210, 265, 15, 330, 185, 95, 245, 45, 305, 120, 225]

function projectColor(projectId: string): {
  dot: string
  bar: string
  chipBg: string
  chipBorder: string
  chipText: string
} {
  let hash = 0
  for (let i = 0; i < projectId.length; i++) hash = (hash * 31 + projectId.charCodeAt(i)) | 0
  const h = PROJECT_HUES[Math.abs(hash) % PROJECT_HUES.length]
  return {
    dot: `hsl(${h} 62% 42%)`,
    bar: `hsl(${h} 62% 55%)`,
    chipBg: `hsl(${h} 65% 93%)`,
    chipBorder: `hsl(${h} 45% 78%)`,
    chipText: `hsl(${h} 55% 26%)`,
  }
}

function DeliverableBoardCard({
  item,
  todayIso,
}: {
  item: DeliverableBoardItem
  todayIso: string
}) {
  const done = item.status === 'done'
  const color = projectColor(item.projectId)

  return (
    <li
      className={`${card} border-l-[3px] p-3.5 pl-4 transition-[box-shadow,border-color] hover:border-line-strong hover:shadow-raised`}
      style={{ borderLeftColor: color.bar }}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0">
          <TaskStatusSelect id={item.id} status={item.status} />
        </span>
        <Link
          href={`/projects/${item.projectId}`}
          className={`min-w-0 flex-1 rounded-control text-sm font-semibold leading-snug ${
            done ? 'text-ink-3 line-through' : 'text-ink hover:text-sprout-deep'
          } ${focus}`}
        >
          {item.title}
        </Link>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-7.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
          <Link
            href={`/projects/${item.projectId}`}
            className="inline-flex items-center gap-1.5 rounded-chip border px-2 py-0.5 font-medium"
            style={{
              backgroundColor: color.chipBg,
              borderColor: color.chipBorder,
              color: color.chipText,
            }}
            title={`Project: ${item.projectName}`}
          >
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: color.dot }}
              aria-hidden="true"
            />
            {item.projectName}
          </Link>
          {item.phaseTitle && <span>· {item.phaseTitle}</span>}
          {item.dueLabel && (
            <span className={item.overdue ? 'font-semibold text-danger' : ''}>
              · {item.dueLabel}
            </span>
          )}
        </div>
        {!done && (
          <AddToTodayButton title={item.title} projectId={item.projectId} dueDate={todayIso} />
        )}
      </div>
    </li>
  )
}

export function DeliverablesView({
  totalCount,
  openCount,
  todayIso,
  boardItems,
  listView,
}: {
  totalCount: number
  openCount: number
  todayIso: string
  boardItems: DeliverableBoardItem[]
  listView: ReactNode
}) {
  const [mode, setMode] = useState<'list' | 'board'>('list')

  const pendingItems = boardItems.filter((i) => i.status !== 'done')
  const completedItems = boardItems.filter((i) => i.status === 'done')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className={`${display.className} text-base font-bold tracking-tight`}>
            Deliverables
          </h2>
          <span className="rounded-full bg-sprout-wash px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sprout-deep">
            {openCount} open · {totalCount} total
          </span>
        </div>

        <div
          role="group"
          aria-label="Deliverables view"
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

      {mode === 'list' ? (
        listView
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-panel border border-line bg-canvas/70 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-chip bg-mango-wash px-2.5 py-0.5 text-xs font-semibold text-mango-deep">
                To do
              </span>
              <span className="text-xs font-semibold tabular-nums text-ink-3">
                {pendingItems.length}
              </span>
            </div>
            {pendingItems.length === 0 ? (
              <p className="rounded-control border border-dashed border-line px-3 py-6 text-center text-xs text-ink-3">
                All deliverables completed.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {pendingItems.map((item) => (
                  <DeliverableBoardCard key={item.id} item={item} todayIso={todayIso} />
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
                {completedItems.length}
              </span>
            </div>
            {completedItems.length === 0 ? (
              <p className="rounded-control border border-dashed border-line px-3 py-6 text-center text-xs text-ink-3">
                Nothing completed yet.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {completedItems.map((item) => (
                  <DeliverableBoardCard key={item.id} item={item} todayIso={todayIso} />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
