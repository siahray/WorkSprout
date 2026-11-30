import { LogoMark } from '@/components/logo-mark'
import { StatusBadge } from '@/components/ui/status-badge'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatDate, peso } from '@/lib/format'
import { callWhen } from '@/lib/call'
import { card, btnSecondary, focus, meta, tableHead, th, rowHover } from '@/lib/ui'
import { display } from '@/lib/fonts'
import type { PortalSnapshot } from '@/lib/client-portal'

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
        {projects.length === 0 ? (
          <EmptyBlock>No active projects right now.</EmptyBlock>
        ) : (
          <div className="space-y-3">
            {projects.map((p, i) => (
              <div key={i} className={`${card} p-5`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium">{p.name}</span>
                  <StatusBadge status={p.status} />
                </div>
                <div className="mt-3 space-y-3">
                  {p.phases.length === 0 ? (
                    <p className="text-sm text-ink-3">No phases set up yet.</p>
                  ) : (
                    p.phases.map((ph, j) => (
                      <div key={j}>
                        <p className="text-sm text-ink-2">{ph.title}</p>
                        <ProgressBar done={ph.doneTasks} total={ph.totalTasks} className="mt-1" />
                      </div>
                    ))
                  )}
                </div>
              </div>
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
