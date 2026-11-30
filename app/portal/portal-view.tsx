import { LogoMark } from '@/components/logo-mark'
import { StatusBadge } from '@/components/ui/status-badge'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatDate, peso } from '@/lib/format'
import { callWhen } from '@/lib/call'
import { card, btnSecondary, focus, meta, tableHead, th, rowHover } from '@/lib/ui'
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

function ProjectCard({ project }: { project: PortalProject }) {
  const totalTasks = project.phases.reduce((n, ph) => n + ph.tasks.length, 0) + project.unphasedTasks.length
  const doneTasks =
    project.phases.reduce((n, ph) => n + ph.tasks.filter((t) => t.status === 'done').length, 0) +
    project.unphasedTasks.filter((t) => t.status === 'done').length

  return (
    <details className={`${card} group p-5`}>
      <summary
        className={`flex cursor-pointer list-none items-center justify-between gap-3 rounded-control [&::-webkit-details-marker]:hidden ${focus}`}
      >
        <span className="font-medium">{project.name}</span>
        <span className="flex items-center gap-3">
          <span className="hidden text-xs text-ink-3 tabular-nums sm:inline">
            {doneTasks} / {totalTasks} tasks
          </span>
          <StatusBadge status={project.status} />
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0 text-ink-4 transition-transform group-open:rotate-180"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>

      <div className="mt-4 space-y-4 border-t border-line pt-4">
        {project.description && <p className="text-sm whitespace-pre-line text-ink-2">{project.description}</p>}
        {project.phases.length === 0 && project.unphasedTasks.length === 0 ? (
          <p className="text-sm text-ink-3">No tasks yet.</p>
        ) : (
          <>
            {project.phases.map((ph, j) => (
              <div key={j}>
                <p className="text-sm font-semibold text-ink-2">{ph.title}</p>
                <ProgressBar
                  done={ph.tasks.filter((t) => t.status === 'done').length}
                  total={ph.tasks.length}
                  className="mt-1 mb-2"
                />
                <div className="divide-y divide-line">
                  {ph.tasks.length === 0 ? (
                    <p className="py-1.5 text-sm text-ink-3">No tasks yet.</p>
                  ) : (
                    ph.tasks.map((t, k) => <TaskRow key={k} task={t} />)
                  )}
                </div>
              </div>
            ))}
            {project.unphasedTasks.length > 0 && (
              <div>
                {project.phases.length > 0 && <p className="text-sm font-semibold text-ink-2">Other tasks</p>}
                <div className="divide-y divide-line">
                  {project.unphasedTasks.map((t, k) => (
                    <TaskRow key={k} task={t} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </details>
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
        <button type="button" onClick={onReset} className={`${btnSecondary} ${focus}`}>
          Use another code
        </button>
      </div>

      <dl className={`${card} grid grid-cols-1 divide-y divide-line overflow-hidden sm:grid-cols-3 sm:divide-y-0 sm:divide-x`}>
        <LedgerCell label="Outstanding balance" value={peso(outstanding)} />
        <LedgerCell label="Active projects" value={String(activeProjects)} />
        <LedgerCell label="Next call" value={nextCall ? formatDate(nextCall.scheduledAt) : '—'} />
      </dl>

      {nextCall && (
        <section className={`${card} p-5`}>
          <h2 className="text-sm font-semibold text-ink-2">Upcoming call</h2>
          <p className="mt-2 font-medium">{nextCall.title}</p>
          <p className="text-sm text-ink-2">{callWhen(nextCall.scheduledAt, nextCall.durationMinutes)}</p>
          {nextCall.location && <p className="mt-1 text-sm text-ink-2">{nextCall.location}</p>}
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
              <ProjectCard key={i} project={p} />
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
