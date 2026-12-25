'use client'

import { useActionState } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { SubmitButton } from '@/components/ui/submit-button'
import { addProjectRevision, closeProjectRevision, deleteProjectRevision } from '../revisions-actions'
import { formatDateTime } from '@/lib/format'
import { alertError, alertOk, btnGhost, btnMango, btnSecondary, card, focus, input } from '@/lib/ui'

export type RevisionRow = {
  id: string
  note: string | null
  status: string
  created_at: string
  closed_at: string | null
}

export type RevisionCommentRow = {
  id: string
  revision_id: string
  author_type: 'client' | 'freelancer'
  author_name: string | null
  body: string
  created_at: string
}

export function RevisionPanel({
  projectId,
  included,
  revisions,
  comments,
}: {
  projectId: string
  included: number | null
  revisions: RevisionRow[]
  comments: RevisionCommentRow[]
}) {
  const [state, formAction] = useActionState(addProjectRevision, {})
  const used = revisions.length
  const extra = included != null ? Math.max(0, used - included) : 0
  const openRound = revisions.find((r) => r.status === 'open') ?? null
  const commentsByRevision = new Map<string, RevisionCommentRow[]>()
  for (const c of comments) {
    const list = commentsByRevision.get(c.revision_id) ?? []
    list.push(c)
    commentsByRevision.set(c.revision_id, list)
  }

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink-2">Revision rounds</h2>
          <p className="mt-0.5 text-xs text-ink-3">
            Open a round, collect client feedback in the portal, then close it and move on.
          </p>
        </div>
        <span className="text-xs tabular-nums text-ink-3">
          {included != null ? `${used} of ${included} included` : `${used} logged`}
        </span>
      </div>

      {included != null && extra > 0 && (
        <p className="mt-3 rounded-lg bg-mango-wash px-3 py-2 text-xs font-medium text-mango-deep">
          {extra} extra round{extra === 1 ? '' : 's'} beyond the included count — bill them on the
          next invoice (a rate-card entry priced per revision works well).
        </p>
      )}

      <form action={formAction} className="mt-4 space-y-2">
        <input type="hidden" name="project_id" value={projectId} />
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <label htmlFor="revision-note" className="sr-only">
            Revision round note
          </label>
          <input
            id="revision-note"
            name="note"
            placeholder={openRound ? 'Close the open round before starting another' : 'What needs revising this round? (optional)'}
            maxLength={500}
            disabled={Boolean(openRound)}
            className={`${input} flex-1`}
          />
          {openRound ? (
            <button
              type="button"
              disabled
              className="shrink-0 justify-center rounded-control border border-line bg-canvas px-4 py-2.5 text-sm font-semibold text-ink-3"
            >
              Round Already Open
            </button>
          ) : (
            <SubmitButton pendingText="Opening…" className={`${btnMango} shrink-0`}>
              Open Revision Round
            </SubmitButton>
          )}
        </div>
        {state.error && (
          <p role="alert" className={alertError}>
            {state.error}
          </p>
        )}
        {state.ok && <p className={alertOk}>{state.ok}</p>}
      </form>

      {revisions.length > 0 && (
        <ul className="mt-4 space-y-3">
          {revisions.map((revision, index) => {
            const roundNumber = revisions.length - index
            const roundComments = commentsByRevision.get(revision.id) ?? []
            const isOpen = revision.status === 'open'
            return (
              <li key={revision.id} className="rounded-control border border-line bg-canvas/40 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">Round {roundNumber}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isOpen ? 'bg-mango-wash text-mango-deep' : 'bg-canvas text-ink-3'
                        }`}
                      >
                        {isOpen ? 'Open' : 'Closed'}
                      </span>
                      {included != null && roundNumber > included && (
                        <span className="rounded-full bg-danger-wash px-2 py-0.5 text-[11px] font-semibold text-danger">
                          Extra
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{revision.note ?? 'Revision round'}</p>
                    <p className="mt-1 text-xs text-ink-3">
                      Opened {formatDateTime(revision.created_at)}
                      {revision.closed_at ? ` · Closed ${formatDateTime(revision.closed_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isOpen && (
                      <ConfirmAction
                        action={closeProjectRevision}
                        id={revision.id}
                        extra={{ project_id: projectId }}
                        tone="confirm"
                        confirmLabel="Close Round"
                        message="Close this revision round? The client will no longer be able to add comments to it."
                        className={`${btnSecondary} px-2.5! py-1.5! text-xs ${focus}`}
                      >
                        Close Round
                      </ConfirmAction>
                    )}
                    <ConfirmAction
                      action={deleteProjectRevision}
                      id={revision.id}
                      extra={{ project_id: projectId }}
                      tone="confirm"
                      message="Remove this revision round? Its comments are deleted and the count goes down by one — use this for mistakes, not to hide work."
                      className={`${btnGhost} px-2! py-1! text-xs`}
                    >
                      Remove
                    </ConfirmAction>
                  </div>
                </div>

                {roundComments.length > 0 ? (
                  <ul className="mt-3 space-y-2 border-t border-line pt-3">
                    {roundComments.map((comment) => (
                      <li key={comment.id} className="text-sm">
                        <p className="text-xs text-ink-3">
                          <span className="font-semibold text-ink-2">
                            {comment.author_name ?? (comment.author_type === 'client' ? 'Client' : 'You')}
                          </span>{' '}
                          · {formatDateTime(comment.created_at)}
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap text-ink-2">{comment.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 border-t border-line pt-3 text-xs text-ink-3">
                    {isOpen ? 'No client requests yet. Share the portal code so they can leave revision notes here.' : 'No comments on this round.'}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
