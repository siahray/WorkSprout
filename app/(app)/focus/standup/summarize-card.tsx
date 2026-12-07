'use client'

import { useActionState, useState } from 'react'
import { alertError, btnPrimary, btnSecondary, card, focus, input } from '@/lib/ui'
import type { StandupSummaryState } from '../actions'

type SummarizeAction = (state: StandupSummaryState, formData: FormData) => Promise<StandupSummaryState>

export function SummarizeCard({ action }: { action: SummarizeAction }) {
  const [state, formAction, pending] = useActionState(action, {})
  const [copied, setCopied] = useState(false)

  async function copySummary() {
    if (!state.summary) return
    try {
      await navigator.clipboard.writeText(state.summary)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">AI Summary</h2>
          <p className="mt-0.5 text-xs text-ink-3">
            Recap your stand-ups — wins, progress, and blockers.
          </p>
        </div>
        <form action={formAction} className="flex items-center gap-2">
          <select name="days" defaultValue="7" className={`${input} w-auto`} aria-label="Summary range">
            <option value="7">Last 7 days</option>
            <option value="14">Last 14 days</option>
            <option value="30">Last 30 days</option>
          </select>
          <button type="submit" disabled={pending} className={`${btnPrimary} ${focus}`}>
            {pending ? 'Summarizing…' : 'Summarize'}
          </button>
        </form>
      </div>

      {state.error && (
        <p role="alert" className={`${alertError} mt-3`}>
          {state.error}
        </p>
      )}

      {state.summary && (
        <div className="mt-4 rounded-control border border-line bg-canvas p-4">
          <div className="space-y-2 text-sm leading-relaxed text-ink-2">
            {state.summary.split('\n').map((line, i) =>
              line.startsWith('## ') ? (
                <h3 key={i} className="pt-1 text-xs font-bold tracking-wide text-ink uppercase">
                  {line.slice(3)}
                </h3>
              ) : line.startsWith('- ') ? (
                <p key={i} className="flex gap-2 pl-1">
                  <span className="text-sprout-deep" aria-hidden="true">
                    •
                  </span>
                  <span>{line.slice(2)}</span>
                </p>
              ) : line.trim() ? (
                <p key={i} className="whitespace-pre-wrap">
                  {line}
                </p>
              ) : null,
            )}
          </div>
          <button
            type="button"
            onClick={copySummary}
            className={`${btnSecondary} mt-3 px-2.5! py-1! text-xs ${focus}`}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
    </section>
  )
}
