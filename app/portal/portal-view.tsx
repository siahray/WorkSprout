import { StatusBadge } from '@/components/ui/status-badge'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatDate, peso } from '@/lib/format'
import { callWhen } from '@/lib/call'
import { card, btnSecondary, focus } from '@/lib/ui'
import type { PortalSnapshot } from '@/lib/client-portal'

export function PortalView({ snapshot, onReset }: { snapshot: PortalSnapshot; onReset: () => void }) {
  const { client, business, projects, invoices, nextCall } = snapshot

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-meta font-medium text-ink-3">Shared by {business.name}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight">
            {client.name}
            {client.company ? <span className="text-ink-3"> · {client.company}</span> : null}
          </h1>
        </div>
        <button type="button" onClick={onReset} className={`${btnSecondary} ${focus}`}>
          Use another code
        </button>
      </div>

      {nextCall && (
        <section className={`${card} p-5`}>
          <h2 className="text-sm font-semibold text-ink-2">Next call</h2>
          <p className="mt-1 font-medium">{nextCall.title}</p>
          <p className="text-sm text-ink-2">{callWhen(nextCall.scheduledAt, nextCall.durationMinutes)}</p>
          {nextCall.location && <p className="mt-1 text-sm text-ink-2">{nextCall.location}</p>}
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-bold tracking-tight">Projects</h2>
        {projects.length === 0 ? (
          <div className={`${card} p-6 text-sm text-ink-2`}>No active projects right now.</div>
        ) : (
          <div className="space-y-3">
            {projects.map((p, i) => (
              <div key={i} className={`${card} p-5`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium">{p.name}</span>
                  <StatusBadge status={p.status} />
                </div>
                {p.phases.length > 0 && (
                  <div className="mt-3 space-y-3">
                    {p.phases.map((ph, j) => (
                      <div key={j}>
                        <p className="text-sm text-ink-2">{ph.title}</p>
                        <ProgressBar done={ph.doneTasks} total={ph.totalTasks} className="mt-1" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold tracking-tight">Invoices</h2>
        {invoices.length === 0 ? (
          <div className={`${card} p-6 text-sm text-ink-2`}>No invoices yet.</div>
        ) : (
          <div className={`${card} divide-y divide-line`}>
            {invoices.map((inv, i) => (
              <a
                key={i}
                href={`/i/${inv.publicToken}`}
                className={`flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-canvas/60 ${focus}`}
              >
                <span>
                  <span className="font-semibold">{inv.number}</span>{' '}
                  <span className="text-sm text-ink-3">{formatDate(inv.issueDate)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-sm tabular-nums text-ink-2">{peso(inv.balance)}</span>
                  <StatusBadge status={inv.status} />
                </span>
              </a>
            ))}
          </div>
        )}
      </section>

      <p className="text-center text-xs text-ink-3">Powered by WorkSprout</p>
    </div>
  )
}
