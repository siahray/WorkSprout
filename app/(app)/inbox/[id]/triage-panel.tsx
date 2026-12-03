'use client'

import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { approveInboxChip, dismissInboxChip } from '../actions'
import { alertError, btnGhost, btnSecondary, card } from '@/lib/ui'
import type { ProposedAction } from '@/lib/ai/triage'

type Chip = ProposedAction & {
  status?: 'proposed' | 'approved' | 'dismissed' | 'failed'
  result?: Record<string, unknown> | null
  error?: string | null
}

function chipLabel(chip: Chip): string {
  switch (chip.kind) {
    case 'create_client':
      return `Create client${chip.name ? ` “${chip.name}”` : ''}`
    case 'book_call':
      return `Book call — ${chip.title}`
    case 'draft_invoice':
      return `Draft invoice — ${chip.description} (${chip.quantity ?? 1} × ₱${chip.unit_amount})`
    case 'add_todo':
      return `Add to-do — ${chip.title}`
  }
}

function chipDetail(chip: Chip): string | null {
  if (chip.kind === 'book_call') {
    const when = new Date(chip.scheduled_at)
    if (!Number.isNaN(when.getTime())) {
      return when.toLocaleString('en-PH', {
        timeZone: 'Asia/Manila',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    }
  }
  if (chip.kind === 'add_todo' && chip.due_date) return `due ${chip.due_date}`
  return null
}

function resultNote(chip: Chip): string | null {
  const r = chip.result
  if (!r) return null
  if (typeof r.invoice_number === 'string') return `Invoice ${r.invoice_number} drafted`
  if (typeof r.client_name === 'string') return `Client “${r.client_name}” created`
  if (typeof r.call_id === 'string') return 'Call scheduled'
  if (typeof r.todo_id === 'string') return 'To-do added'
  return 'Done'
}

const URGENCY_STYLE: Record<string, string> = {
  high: 'bg-danger/10 text-danger',
  normal: 'bg-canvas text-ink-2',
  low: 'bg-canvas text-ink-3',
}

function ChipButton({
  action,
  actionId,
  index,
  children,
  pendingText,
  className,
}: {
  action: (state: { error?: string; ok?: string }, formData: FormData) => Promise<{ error?: string; ok?: string }>
  actionId: string
  index: number
  children: React.ReactNode
  pendingText: string
  className: string
}) {
  const [state, formAction] = useActionState(action, {})
  const { pending } = useFormStatus()
  return (
    <form action={formAction} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="action_id" value={actionId} />
      <input type="hidden" name="chip_index" value={index} />
      <button type="submit" disabled={pending} className={className}>
        {pending ? pendingText : children}
      </button>
      <ChipState state={state} />
    </form>
  )
}

function ChipState({ state }: { state: { error?: string; ok?: string } }) {
  if (state.error) {
    return (
      <span role="alert" className={`${alertError} text-xs`}>
        {state.error}
      </span>
    )
  }
  if (state.ok) {
    return (
      <span role="status" className="text-xs font-medium text-sprout-deep">
        {state.ok}
      </span>
    )
  }
  return null
}

export function TriagePanel({
  actionId,
  intent,
  isLead,
  urgency,
  summary,
  replyDraft,
  chips,
}: {
  actionId: string
  intent: string
  isLead: boolean
  urgency: string
  summary: string
  replyDraft: string
  chips: Chip[]
}) {
  const [copied, setCopied] = useState(false)

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(replyDraft)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable (permissions) — the text is still selectable.
    }
  }

  return (
    <section className={`${card} mb-6 px-5 py-4`} aria-label="AI summary">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-body font-semibold text-ink">AI summary</h2>
        <span className="rounded-full bg-sprout/15 px-2 py-0.5 text-[11px] font-semibold text-sprout-deep">
          {intent}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${URGENCY_STYLE[urgency] ?? URGENCY_STYLE.normal}`}>
          {urgency} urgency
        </span>
        {isLead && (
          <span className="rounded-full bg-mango/15 px-2 py-0.5 text-[11px] font-semibold text-ink">
            possible lead
          </span>
        )}
      </header>

      <p className="mt-3 text-body text-ink-2">{summary}</p>

      {replyDraft && (
        <div className="mt-4 rounded-control border border-line bg-canvas/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-small font-semibold text-ink-2">Draft reply — review before sending</p>
            <button type="button" onClick={copyDraft} className={`${btnGhost} px-2.5 py-1! text-xs`}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-small text-ink">{replyDraft}</p>
        </div>
      )}

      {chips.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-small font-semibold text-ink-2">Suggested actions</p>
          <ul className="mt-2 space-y-2">
            {chips.map((chip, index) => {
              const status = chip.status ?? 'proposed'
              const detail = chipDetail(chip)
              return (
                <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-small text-ink">{chipLabel(chip)}</p>
                    {detail && <p className="text-xs text-ink-3">{detail}</p>}
                    {status === 'failed' && chip.error && (
                      <p role="alert" className={`${alertError} text-xs`}>
                        {chip.error}
                      </p>
                    )}
                    {status === 'approved' && (
                      <p className="text-xs font-medium text-sprout-deep">{resultNote(chip)}</p>
                    )}
                    {status === 'dismissed' && (
                      <p className="text-xs text-ink-4">Dismissed</p>
                    )}
                  </div>
                  {status === 'proposed' && (
                    <span className="flex shrink-0 items-center gap-2">
                      <ChipButton
                        action={approveInboxChip}
                        actionId={actionId}
                        index={index}
                        pendingText="…"
                        className={`${btnSecondary} px-2.5 py-1! text-xs`}
                      >
                        Approve
                      </ChipButton>
                      <ChipButton
                        action={dismissInboxChip}
                        actionId={actionId}
                        index={index}
                        pendingText="…"
                        className={`${btnGhost} px-2.5 py-1! text-xs`}
                      >
                        Dismiss
                      </ChipButton>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
