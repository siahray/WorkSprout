'use client'

import { startTransition, useActionState, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { LogoMark } from '@/components/logo-mark'
import { BackLink } from '@/components/ui/back-link'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { CountUpValue } from '@/components/ui/count-up'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatDate, formatDateTime, money } from '@/lib/format'
import { callJoinUrl, callWhen } from '@/lib/call'
import { portalCalendarEvents, lastDeliverableDue } from '@/lib/portal-calendar'
import { projectLinkLabel } from '@/lib/project-links'
import { alertError, alertOk, btnMango, btnSecondary, card, focus, input, meta, rowHover, tableHead, th } from '@/lib/ui'
import { display } from '@/lib/fonts'
import type { PortalProject, PortalSnapshot, PortalTask } from '@/lib/client-portal'
import { PortalCalendar } from './portal-calendar'
import { refreshPortalSnapshot, submitRevisionComment, type RevisionCommentState } from './actions'

function TaskRow({ task }: { task: PortalTask }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className={task.status === 'done' ? 'text-ink-3 line-through' : 'text-ink'}>{task.title}</span>
      <StatusBadge status={task.status} />
    </div>
  )
}

function projectDelivery(project: PortalProject): string | null {
  return lastDeliverableDue([
    ...project.phases.flatMap((phase) => phase.tasks),
    ...project.unphasedTasks,
  ])
}

function ProjectRow({ project, href }: { project: PortalProject; href: string }) {
  const totalTasks = project.phases.reduce((n, ph) => n + ph.tasks.length, 0) + project.unphasedTasks.length
  const doneTasks =
    project.phases.reduce((n, ph) => n + ph.tasks.filter((t) => t.status === 'done').length, 0) +
    project.unphasedTasks.filter((t) => t.status === 'done').length
  const delivery = projectDelivery(project)
  const activeRevision = project.revisions.some((r) => r.status === 'open')

  return (
    <Link
      href={href}
      scroll
      className={`flex items-center justify-between gap-3 ${card} p-5 hover:border-line-strong ${focus}`}
    >
      <span>
        <span className="font-medium">{project.name}</span>
        {delivery && (
          <span className="block text-xs text-ink-3">Delivery {formatDate(delivery)}</span>
        )}
        {(project.fixedRate != null || project.hourlyRate != null) && (
          <span className="block text-xs font-medium text-ink-2 tabular-nums">
            {project.fixedRate != null && `${money(project.fixedRate, project.currency)} fixed`}
            {project.fixedRate != null && project.hourlyRate != null && ' · '}
            {project.hourlyRate != null && `${money(project.hourlyRate, project.currency)}/hr`}
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center justify-end gap-3">
        <span className="hidden text-xs text-ink-3 tabular-nums sm:inline">
          {doneTasks} / {totalTasks} tasks
        </span>
        {activeRevision && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-mango-wash px-2.5 py-1 text-[11px] font-semibold text-mango-deep">
            <span className="h-1.5 w-1.5 rounded-full bg-mango" aria-hidden="true" />
            Revision active
          </span>
        )}
        <StatusBadge status={project.status} />
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-4">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </span>
    </Link>
  )
}

function RevisionCommentForm({
  projectId,
  revisionId,
  onSent,
}: {
  projectId: string
  revisionId: string
  onSent: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [state, formAction, pending] = useActionState(
    async (prev: RevisionCommentState, formData: FormData) => {
      const result = await submitRevisionComment(prev, formData)
      if (result.ok) {
        formRef.current?.reset()
        onSent()
      }
      return result
    },
    {},
  )

  return (
    <form ref={formRef} action={formAction} className="mt-3 space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="revision_id" value={revisionId} />
      <label htmlFor={`revision-note-${revisionId}`} className="sr-only">
        Revision request
      </label>
      <textarea
        id={`revision-note-${revisionId}`}
        name="body"
        required
        maxLength={2000}
        rows={3}
        placeholder="Describe what needs to be revised…"
        className={`${input} resize-y`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={`${btnMango} ${focus}`}>
          {pending ? 'Sending…' : 'Send revision note'}
        </button>
        {state.error && <p role="alert" className={alertError}>{state.error}</p>}
        {state.ok && <p className={alertOk}>{state.ok}</p>}
      </div>
    </form>
  )
}

function ProjectDetailView({
  project,
  backHref,
  onRefresh,
}: {
  project: PortalProject
  backHref: string
  onRefresh: () => void
}) {
  const totalTasks = project.phases.reduce((n, ph) => n + ph.tasks.length, 0) + project.unphasedTasks.length
  const doneTasks =
    project.phases.reduce((n, ph) => n + ph.tasks.filter((t) => t.status === 'done').length, 0) +
    project.unphasedTasks.filter((t) => t.status === 'done').length
  const used = project.revisions.length
  const included = project.revisionsIncluded
  const extra = included != null ? Math.max(0, used - included) : 0

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <LogoMark size={40} className="shrink-0" />
        <BackLink href={backHref} label="Back" />
      </div>

      <div className={`${card} p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">{project.name}</h1>
          <StatusBadge status={project.status} />
        </div>
        {project.description && <p className="mt-2 whitespace-pre-line text-ink-2">{project.description}</p>}
        <p className="mt-3 text-sm text-ink-3 tabular-nums">
          {doneTasks} / {totalTasks} tasks done
        </p>
        {(project.fixedRate != null || project.hourlyRate != null) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {project.fixedRate != null && (
              <span className="rounded-chip border border-line bg-canvas px-2.5 py-1 font-semibold text-ink">
                Fixed fee · {money(project.fixedRate, project.currency)}
              </span>
            )}
            {project.hourlyRate != null && (
              <span className="rounded-chip border border-line bg-canvas px-2.5 py-1 font-semibold text-ink">
                {money(project.hourlyRate, project.currency)} / hour
              </span>
            )}
          </div>
        )}
      </div>

      {project.links.length > 0 && (
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-bold tracking-tight">Shared links</h2>
          <p className="mt-1 text-sm text-ink-2">Work your freelancer has shared for this project.</p>
          <ul className="mt-4 divide-y divide-line">
            {project.links.map((link, i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`min-w-0 flex-1 truncate text-sm font-medium text-sprout-deep hover:underline ${focus}`}
                >
                  {projectLinkLabel(link.label, link.url)}
                </a>
                <span className="hidden max-w-56 truncate text-xs text-ink-3 sm:inline">{link.url}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-4">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <path d="M15 3h6v6" />
                  <path d="M10 14 21 3" />
                </svg>
              </li>
            ))}
          </ul>
        </section>
      )}

      {project.phases.length === 0 && project.unphasedTasks.length === 0 ? (
        <div className={`${card} p-6 text-center text-sm text-ink-2`}>No tasks yet.</div>
      ) : (
        <div className="space-y-6">
          {project.phases.map((ph, j) => {
            const delivery = lastDeliverableDue(ph.tasks)
            return (
              <section key={j} className={`${card} p-5`}>
                <h2 className="font-semibold">{ph.title}</h2>
                {delivery && (
                  <p className="mt-0.5 text-xs text-ink-3">
                    Phase Delivery Date · {formatDate(delivery)}
                  </p>
                )}
                <ProgressBar
                  done={ph.tasks.filter((t) => t.status === 'done').length}
                  total={ph.tasks.length}
                  className="mt-2 mb-3"
                />
                <div className="divide-y divide-line">
                  {ph.tasks.length === 0 ? (
                    <p className="py-1.5 text-sm text-ink-3">No tasks yet.</p>
                  ) : (
                    ph.tasks.map((t, k) => <TaskRow key={k} task={t} />)
                  )}
                </div>
              </section>
            )
          })}
          {project.unphasedTasks.length > 0 && (
            <section className={`${card} p-5`}>
              {project.phases.length > 0 && <h2 className="font-semibold">Other tasks</h2>}
              <div className="mt-2 divide-y divide-line">
                {project.unphasedTasks.map((t, k) => (
                  <TaskRow key={k} task={t} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <section className={`${card} p-6`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Revision rounds</h2>
            <p className="mt-1 text-sm text-ink-2">
              When a revision round is open, tell us exactly what needs to change.
            </p>
          </div>
          {included != null && (
            <p className="text-sm text-ink-3 tabular-nums">
              {Math.min(used, included)} of {included} included
              {extra > 0 ? ` · ${extra} extra` : ''}
            </p>
          )}
        </div>

        {extra > 0 && (
          <p className="mt-3 rounded-lg bg-mango-wash px-3 py-2 text-sm font-medium text-mango-deep">
            This project has {extra} extra revision round{extra === 1 ? '' : 's'} beyond the included amount. Extra rounds may be billed separately.
          </p>
        )}

        {project.revisions.length === 0 ? (
          <p className="mt-4 text-sm text-ink-3">No revision rounds yet.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {project.revisions.map((revision, index) => {
              const roundNumber = project.revisions.length - index
              const isOpen = revision.status === 'open'
              return (
                <li key={revision.id} className="rounded-control border border-line bg-canvas/40 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">Round {roundNumber}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${isOpen ? 'bg-mango-wash text-mango-deep' : 'bg-canvas text-ink-3'}`}>
                      {isOpen ? 'Open for feedback' : 'Closed'}
                    </span>
                    {included != null && roundNumber > included && (
                      <span className="rounded-full bg-danger-wash px-2 py-0.5 text-[11px] font-semibold text-danger">Extra</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-ink-2">{revision.note ?? 'Revision round'}</p>
                  <p className="mt-1 text-xs text-ink-3">
                    Opened {formatDateTime(revision.createdAt)}
                    {revision.closedAt ? ` · Closed ${formatDateTime(revision.closedAt)}` : ''}
                  </p>

                  {revision.comments.length > 0 && (
                    <ul className="mt-3 space-y-2 border-t border-line pt-3">
                      {revision.comments.map((comment) => (
                        <li key={comment.id} className="text-sm">
                          <p className="text-xs text-ink-3">
                            <span className="font-semibold text-ink-2">
                              {comment.authorName ?? (comment.authorType === 'client' ? 'You' : 'Team')}
                            </span>
                            {' · '}
                            {formatDateTime(comment.createdAt)}
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-ink-2">{comment.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}

                  {isOpen ? (
                    <div className="mt-3 border-t border-line pt-3">
                      <p className="text-xs font-medium text-ink-3">What needs to be revised?</p>
                      <RevisionCommentForm projectId={project.id} revisionId={revision.id} onSent={onRefresh} />
                    </div>
                  ) : (
                    revision.comments.length === 0 && <p className="mt-3 border-t border-line pt-3 text-xs text-ink-3">No comments on this round.</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

/** One figure in the summary strip — mirrors the dashboard's ledger cells. */
function LedgerCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-panel px-5 py-4">
      <dt className={meta}>{label}</dt>
      <dd className={`${display.className} mt-2 text-figure font-extrabold tabular-nums text-ink`}>
        <CountUpValue value={value} />
      </dd>
    </div>
  )
}

function EmptyBlock({ children }: { children: string }) {
  return <div className={`${card} p-6 text-center text-sm text-ink-2`}>{children}</div>
}

export function PortalView({
  snapshot: initial,
  onReset,
}: {
  snapshot: PortalSnapshot
  onReset: () => void
}) {
  const [snapshot, setSnapshot] = useState(initial)
  const [prevInitial, setPrevInitial] = useState(initial)
  if (prevInitial !== initial) {
    setPrevInitial(initial)
    setSnapshot(initial)
  }
  const { client, business, projects, invoices, calls, nextCall, announcements } = snapshot
  const searchParams = useSearchParams()
  const [confirmReset, setConfirmReset] = useState(false)
  const projectParam = searchParams.get('project')
  const selectedProject = projectParam !== null ? projects[Number(projectParam)] : undefined

  function refresh() {
    startTransition(async () => {
      const next = await refreshPortalSnapshot()
      if (next) setSnapshot(next)
    })
  }

  if (selectedProject) {
    return (
      <div className="mx-auto w-full min-h-screen max-w-6xl px-4 py-10 sm:py-16">
        <ProjectDetailView project={selectedProject} backHref="/portal" onRefresh={refresh} />
      </div>
    )
  }

  // Invoices can be billed in different currencies; sum per currency rather
  // than adding pesos to dollars.
  const outstandingByCurrency = new Map<string, number>()
  for (const inv of invoices) {
    if (inv.status !== 'sent' && inv.status !== 'partial') continue
    outstandingByCurrency.set(inv.currency, (outstandingByCurrency.get(inv.currency) ?? 0) + inv.balance)
  }
  const outstandingLabel =
    [...outstandingByCurrency.entries()].map(([cur, sum]) => money(sum, cur)).join(' + ') || money(0)
  const activeProjects = projects.filter((p) => p.status === 'active').length
  const calendarEvents = portalCalendarEvents(calls, invoices)

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <LogoMark size={40} className="shrink-0" />
          <div>
            <p className={meta}>Shared by {business.name}</p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight">
              {client.name}
              {client.company ? <span className="text-ink-3"> · {client.company}</span> : null}
            </h1>
          </div>
        </div>
        <button type="button" onClick={() => setConfirmReset(true)} className={`${btnSecondary} ${focus}`}>
          Use another code
        </button>
      </div>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Use a different code?"
        message="This clears the code you entered and takes you back to the sign-in screen. You'll need the code again to see this portal."
        confirmLabel="Use another code"
        tone="confirm"
        onConfirm={() => {
          setConfirmReset(false)
          onReset()
        }}
      />

      {announcements.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold tracking-tight">Announcements</h2>
          <div className="space-y-3">
            {announcements.map((a, i) => (
              <article
                key={i}
                className={`${card} border-l-4 border-l-mango p-5`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-mango-wash text-mango-deep">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m3 11 18-5v12L3 14v-3z" />
                        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                      </svg>
                    </span>
                    <h3 className="font-semibold text-ink">{a.title}</h3>
                  </div>
                  <time
                    className="shrink-0 rounded-chip bg-canvas px-2.5 py-1 text-xs font-medium text-ink-3"
                    dateTime={a.createdAt}
                  >
                    {formatDate(a.createdAt)}
                  </time>
                </div>
                <p className="mt-2.5 whitespace-pre-line pl-9.5 text-sm leading-relaxed text-ink-2">
                  {a.body}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      <dl className={`${card} grid grid-cols-1 divide-y divide-line overflow-hidden sm:grid-cols-3 sm:divide-y-0 sm:divide-x`}>
        <LedgerCell label="Outstanding balance" value={outstandingLabel} />
        <LedgerCell label="Active projects" value={String(activeProjects)} />
        <LedgerCell label="Next call" value={nextCall ? formatDate(nextCall.scheduledAt) : '—'} />
      </dl>

      {nextCall && (() => {
        const join = callJoinUrl(nextCall.location)
        return (
          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Upcoming call</h2>
            <p className="mt-2 font-medium">{nextCall.title}</p>
            <p className="text-sm text-ink-2">{callWhen(nextCall.scheduledAt, nextCall.durationMinutes)}</p>
            {nextCall.location && (
              <p className="mt-1.5 text-sm text-ink-2">
                {join ? (
                  <a
                    href={join}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 font-semibold text-sprout-deep underline-offset-2 hover:underline ${focus}`}
                  >
                    <span>Join call</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                ) : (
                  nextCall.location
                )}
              </p>
            )}
          </section>
        )
      })()}

      {calendarEvents.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold tracking-tight">Calendar</h2>
          <PortalCalendar events={calendarEvents} />
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-bold tracking-tight">Projects</h2>
        <p className="mb-3 -mt-1 text-xs text-ink-3">Open a project to see its full task list.</p>
        {projects.length === 0 ? (
          <EmptyBlock>No active projects right now.</EmptyBlock>
        ) : (
          <div className="space-y-3">
            {projects.map((p, i) => (
              <ProjectRow key={i} project={p} href={`/portal?project=${i}`} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold tracking-tight">Invoices</h2>
        {invoices.length === 0 ? (
          <EmptyBlock>No invoices yet.</EmptyBlock>
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Invoice</th>
                    <th className={th}>Issued</th>
                    <th className={th}>Due</th>
                    <th className={`${th} text-right`}>Total</th>
                    <th className={`${th} text-right`}>Balance</th>
                    <th className={th}>
                      <span className="sr-only">Status</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoices.map((inv, i) => (
                    <tr key={i} className={rowHover}>
                      <td className="px-5 py-3.5">
                        <a href={`/i/${inv.publicToken}`} className={`font-semibold text-sprout-deep hover:underline ${focus}`}>
                          {inv.number}
                        </a>
                      </td>
                      <td className="px-5 py-3.5 text-ink-2">{formatDate(inv.issueDate)}</td>
                      <td className="px-5 py-3.5 text-ink-2">{inv.dueDate ? formatDate(inv.dueDate) : '—'}</td>
                      <td className="px-5 py-3.5 text-right tabular-nums">{money(inv.total, inv.currency)}</td>
                      <td className="px-5 py-3.5 text-right tabular-nums font-medium">{money(inv.balance, inv.currency)}</td>
                      <td className="px-5 py-3.5 text-right">
                        <StatusBadge status={inv.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <div className="space-y-1 text-center text-xs text-ink-3">
        {business.email && (
          <p>
            Questions? Email{' '}
            <a href={`mailto:${business.email}`} className={`font-medium text-sprout-deep hover:underline ${focus}`}>
              {business.email}
            </a>
          </p>
        )}
        <p>Powered by WorkSprout</p>
      </div>
    </div>
  )
}
