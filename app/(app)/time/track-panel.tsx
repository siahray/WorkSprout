'use client'

import { useState } from 'react'
import { StartTimer, type ProjectOption } from './timer-controls'
import { TimeEntryForm } from './entry-form'
import type { FormState } from '@/lib/validation'
import { card, focus } from '@/lib/ui'
import { display } from '@/lib/fonts'

const TABS = [
  { key: 'timer', label: 'Timer' },
  { key: 'manual', label: 'Manual' },
] as const

export function TrackPanel({
  projects,
  initialProjectId,
  hasRunning,
  manualAction,
}: {
  projects: ProjectOption[]
  initialProjectId?: string
  hasRunning: boolean
  manualAction: (state: FormState, formData: FormData) => Promise<FormState>
}) {
  const [tab, setTab] = useState<'timer' | 'manual'>('timer')
  const [hasSwitched, setHasSwitched] = useState(false)

  function selectTab(next: 'timer' | 'manual') {
    if (next === tab) return
    setHasSwitched(true)
    setTab(next)
  }

  return (
    <section className={`${card} p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={`${display.className} text-lg font-bold tracking-tight`}>Track time</h2>
        <div className="relative inline-grid grid-cols-2 rounded-full border border-line bg-canvas p-1">
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-ink shadow-panel transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              tab === 'manual' ? 'translate-x-full' : 'translate-x-0'
            }`}
          />
          {TABS.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => selectTab(item.key)}
                aria-pressed={active}
                className={`relative z-10 rounded-full px-3.5 py-1.5 text-center text-sm font-semibold transition-colors duration-200 ${focus} ${
                  active ? 'text-white' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      <div key={tab} className={`mt-5 ${hasSwitched ? 'animate-rise-in' : ''}`}>
        {tab === 'timer' ? (
          <div className="max-w-2xl">
            <StartTimer
              projects={projects}
              initialProjectId={initialProjectId}
              hasRunning={hasRunning}
              bare
            />
          </div>
        ) : (
          <TimeEntryForm action={manualAction} projects={projects} cancelHref="/time" bare />
        )}
      </div>
    </section>
  )
}
