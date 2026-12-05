'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { LogoMark } from '@/components/logo-mark'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatDate, peso } from '@/lib/format'
import { callJoinUrl, callWhen } from '@/lib/call'
import { card, btnSecondary, focus, meta, rowHover, tableHead, th } from '@/lib/ui'
import { display } from '@/lib/fonts'
import type { PortalProject, PortalSnapshot, PortalTask } from '@/lib/client-portal'

function TaskRow({ task }: { task: PortalTask }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className={task.status === 'done' ? 'text-ink-3 line-through' : 'text-ink'}>{task.title}</span>
      <StatusBadge status={task.status} />
    </div>
  )
}

function ProjectRow({ project, href }: { project: PortalProject; href: string }) {
  const totalTasks = project.phases.reduce((n, ph) => n + ph.tasks.length, 0) + project.unphasedTasks.length
  const doneTasks =
    project.phases.reduce((n, ph) => n + ph.tasks.filter((t) => t.status === 'done').length, 0) +
    project.unphasedTasks.filter((t) => t.status === 'done').length

  return (
    <Link
      href={href}
      scroll
      className={`flex items-center justify-between gap-3 ${card} p-5 hover:border-line-strong ${focus}`}
    >
      <span className="font-medium">{project.name}</span>
      <span className="flex items-center gap-3">
        <span className="hidden text-xs text-ink-3 tabular-nums sm:inline">
          {doneTasks} / {totalTasks} tasks
        </span>
        <StatusBadge status={project.status} />
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-4">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </span>
    </Link>
  )
}

function ProjectDetailView({ project, backHref }: { project: PortalProject; backHref: string }) {
  const totalTasks = project.phases.reduce((n, ph) => n + ph.tasks.length, 0) + project.unphasedTasks.length
  const doneTasks =
    project.phases.reduce((n, ph) => n + ph.tasks.filter((t) => t.status === 'done').length, 0) +
    project.unphasedTasks.filter((t) => t.status === 'done').length

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <LogoMark size={40} className="shrink-0" />
        <Link href={backHref} scroll className={`${btnSecondary} ${focus}`}>
          ← Back
        </Link>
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
      </div>

      {project.phases.length === 0 && project.unphasedTasks.length === 0 ? (
        <div className={`${card} p-6 text-center text-sm text-ink-2`}>No tasks yet.</div>
      ) : (
        <div className="space-y-6">
          {project.phases.map((ph, j) => (
            <section key={j} className={`${card} p-5`}>
              <h2 className="font-semibold">{ph.title}</h2>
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
          ))}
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
    </div>
  )
}

/** One figure in the summary strip — mirrors the dashboard's ledger cells. */
function LedgerCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-panel px-5 py-4">
      <dt className={meta}>{label}</dt>
      <dd className={`${display.className} mt-2 text-figure font-extrabold tabular-nums text-ink`}>{value}</dd>
    </div>
  )
}

function EmptyBlock({ children }: { children: string }) {
  return <div className={`${card} p-6 text-center text-sm text-ink-2`}>{children}</div>
}

export function PortalView({ snapshot, onReset }: { snapshot: PortalSnapshot; onReset: () => void }) {
  const { client, business, projects, invoices, nextCall } = snapshot
  const searchParams = useSearchParams()
  const [confirmReset, setConfirmReset] = useState(false)
  const projectParam = searchParams.get('project')
  const selectedProject = projectParam !== null ? projects[Number(projectParam)] : undefined

  if (selectedProject) {
    return (
      <div className="mx-auto w-full min-h-screen max-w-6xl px-4 py-10 sm:py-16">
        <ProjectDetailView project={selectedProject} backHref="/portal" />
      </div>
    )
  }

  const outstanding = invoices
    .filter((inv) => inv.status === 'sent' || inv.status === 'partial')
    .reduce((sum, inv) => sum + inv.balance, 0)
  const activeProjects = projects.filter((p) => p.status === 'active').length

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

      <dl className={`${card} grid grid-cols-1 divide-y divide-line overflow-hidden sm:grid-cols-3 sm:divide-y-0 sm:divide-x`}>
        <LedgerCell label="Outstanding balance" value={peso(outstanding)} />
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
                      <td className="px-5 py-3.5 text-right tabular-nums">{peso(inv.total)}</td>
                      <td className="px-5 py-3.5 text-right tabular-nums font-medium">{peso(inv.balance)}</td>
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
