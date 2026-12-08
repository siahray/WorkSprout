'use client'

import { useState, type ReactNode } from 'react'
import { focus } from '@/lib/ui'

const TABS = [
  {
    key: 'calendar',
    label: 'Calendar',
    activePill: 'bg-ink text-white shadow-panel',
    activeBadge: 'bg-white/20 text-white',
    idleBadge: 'bg-canvas text-ink-3',
  },
  {
    key: 'todos',
    label: 'To-dos',
    activePill: 'bg-ink text-white shadow-panel',
    activeBadge: 'bg-sprout text-white',
    idleBadge: 'bg-sprout-wash text-sprout-deep',
  },
  {
    key: 'deliverables',
    label: 'Deliverables',
    activePill: 'bg-sprout-deep text-white shadow-panel',
    activeBadge: 'bg-white/20 text-white',
    idleBadge: 'bg-sprout-wash text-sprout-deep',
  },
  {
    key: 'calls',
    label: 'Calls',
    activePill: 'bg-mango text-ink shadow-panel',
    activeBadge: 'bg-ink/15 text-ink',
    idleBadge: 'bg-mango-wash text-mango-deep',
  },
] as const

type TabKey = (typeof TABS)[number]['key']

export function FocusTabs({
  calendarCount,
  dayTotal,
  deliverableCount,
  callCount,
  stats,
  calendar,
  todoSidebar,
  todoList,
  deliverablesList,
  callSidebar,
  callList,
}: {
  calendarCount?: number
  dayTotal: number
  deliverableCount: number
  callCount: number
  stats: ReactNode
  calendar: ReactNode
  todoSidebar: ReactNode
  todoList: ReactNode
  deliverablesList: ReactNode
  callSidebar: ReactNode
  callList: ReactNode
}) {
  const [view, setView] = useState<TabKey>('calendar')
  const [hasSwitched, setHasSwitched] = useState(false)

  const counts: Record<TabKey, number | undefined> = {
    calendar: calendarCount,
    todos: dayTotal,
    deliverables: deliverableCount,
    calls: callCount,
  }

  function selectTab(next: TabKey) {
    if (next === view) return
    setHasSwitched(true)
    setView(next)
  }

  return (
    <div className="space-y-6">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-line bg-panel p-1 shadow-panel">
        {TABS.map((tab) => {
          const active = view === tab.key
          const count = counts[tab.key]
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => selectTab(tab.key)}
              aria-pressed={active}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${focus} ${
                active ? tab.activePill : 'text-ink-2 hover:bg-canvas hover:text-ink'
              }`}
            >
              <span>{tab.label}</span>
              {count !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs leading-none font-bold tabular-nums ${
                    active ? tab.activeBadge : count > 0 ? tab.idleBadge : 'bg-canvas text-ink-3'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {view === 'calendar' && (
        <div key="calendar" className={`space-y-6 ${hasSwitched ? 'animate-rise-in' : ''}`}>
          {calendar}
        </div>
      )}

      {view === 'todos' && (
        <div key="todos" className={`space-y-6 ${hasSwitched ? 'animate-rise-in' : ''}`}>
          {stats}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,390px)] lg:items-start">
            <div className="min-w-0">{todoList}</div>
            {todoSidebar}
          </div>
        </div>
      )}

      {view === 'deliverables' && (
        <div key="deliverables" className={`space-y-6 ${hasSwitched ? 'animate-rise-in' : ''}`}>
          {deliverablesList}
        </div>
      )}

      {view === 'calls' && (
        <div key="calls" className={`space-y-6 ${hasSwitched ? 'animate-rise-in' : ''}`}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,390px)] lg:items-start">
            <div className="min-w-0">{callList}</div>
            {callSidebar}
          </div>
        </div>
      )}
    </div>
  )
}
