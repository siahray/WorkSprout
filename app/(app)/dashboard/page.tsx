import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { formatDate, formatPercent, hoursFromMinutes, money, nowDateInput } from '@/lib/format'
import { bucketByCurrency, bucketInHome, homeCurrency, moneyLabel, type MoneyPart } from '@/lib/fx'
import { PageHeader } from '@/components/ui/page-header'
import { StatusBadge } from '@/components/ui/status-badge'
import { EmptyState } from '@/components/ui/empty-state'
import { CountUpValue } from '@/components/ui/count-up'
import { card, btnPrimary, btnSecondary, focus, meta, panelHeader, panelTitle, th, tableHead, rowHover } from '@/lib/ui'
import { display } from '@/lib/fonts'

export const metadata: Metadata = {
  title: 'Dashboard · WorkSprout',
}

type TodoRow = { id: string; title: string; completed_at: string | null }
type ProjectRow = { id: string; name: string; status: string | null; client: { id: string; name: string } | null }
type ClientRow = { id: string; name: string; company: string | null }
type MarginProject = {
  id: string
  name: string
  invoicedLabel: string
  expensesLabel: string
  netLabel: string
  pct: number | null
  hasBilling: boolean
  netNegative: boolean
  sortKey: number
}

/**
 * One figure in the ledger strip. Monochrome on purpose — the strip is a
 * summary, and colour is held back for the health rows where it means
 * something. Figures are set in the display face so the numbers read as the
 * subject of the screen rather than as labels with values attached.
 */
function LedgerCell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-panel px-5 py-4">
      <dt className={meta}>{label}</dt>
      <dd className={`${display.className} mt-2 text-figure font-extrabold tabular-nums text-ink`}>
        <CountUpValue value={value} />
      </dd>
      {hint && <p className="mt-1.5 text-meta text-ink-3">{hint}</p>}
    </div>
  )
}

/**
 * One line of the month's figures. A definition list, not four more cards:
 * label left, figure right, a hairline between — the shape of a statement.
 */
function HealthRow({
  label,
  value,
  hint,
  tone = 'ink',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'ink' | 'sprout' | 'danger'
}) {
  const colour = { ink: 'text-ink', sprout: 'text-sprout-deep', danger: 'text-danger' }[tone]
  return (
    <div className="flex items-baseline justify-between gap-4 px-5 py-3.5">
      <dt className="text-small text-ink-2">{label}</dt>
      <dd className="text-right">
        <span className={`text-lead font-semibold tabular-nums ${colour}`}>
          <CountUpValue value={value} />
        </span>
        {hint && <span className="mt-0.5 block text-meta text-ink-3">{hint}</span>}
      </dd>
    </div>
  )
}

function Panel({ title, href, children }: { title: string; href: string; children: ReactNode }) {
  return (
    <div className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className={panelTitle}>{title}</h3>
        <Link href={href} className={`text-small font-medium text-sprout-deep hover:underline ${focus}`}>
          View All
        </Link>
      </div>
      <div className="mt-3.5">{children}</div>
    </div>
  )
}

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims) redirect('/login')

  const userId = claims.sub
  const todayIso = nowDateInput()

  const monthStartIso = `${todayIso.slice(0, 7)}-01`

  const [
    recentRes,
    outstandingRes,
    billedRes,
    projectInvoiceTotalsRes,
    paymentsRes,
    clientsRes,
    projectsRes,
    unbilledRes,
    todayTodosRes,
    topProjectsRes,
    clientsListRes,
    expenseMonthRes,
    projectExpenseTotalsRes,
    marginProjectsRes,
    invoiceCountRes,
    pendingClaimsRes,
  ] = await Promise.all([
    // Stats and margins used to come from downloading every invoice and
    // expense row; now each number has a bounded query or a SQL aggregate.
    supabase
      .from('invoice_balances')
      .select('id, number, status, total, balance, issue_date, client_name, project_id, currency')
      .order('created_at', { ascending: false })
      .limit(5),
    supabase.from('invoice_balances').select('balance, currency').in('status', ['sent', 'partial']),
    supabase
      .from('invoice_balances')
      .select('total, currency')
      .neq('status', 'void')
      .gte('issue_date', monthStartIso),
    supabase.rpc('project_invoice_totals'),
    supabase.from('payments').select('amount, invoice:invoices(currency)').gte('paid_at', monthStartIso),
    // Active clients only — the count matches the clients list and the panel below.
    supabase.from('clients').select('id', { count: 'exact', head: true }).is('deleted_at', null).is('archived_at', null),
    supabase.from('projects').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'active'),
    supabase
      .from('time_entries')
      .select('duration_minutes')
      .eq('billable', true)
      .is('invoice_id', null)
      .not('end_time', 'is', null),
    supabase
      .from('todos')
      .select('id, title, completed_at')
      .eq('user_id', userId)
      .eq('due_date', todayIso)
      .order('completed_at', { ascending: true, nullsFirst: true })
      .order('created_at', { ascending: true })
      .limit(5),
    supabase
      .from('projects')
      .select('id, name, status, client:clients(id, name)')
      .order('created_at', { ascending: false })
      .limit(3),
    supabase.from('clients').select('id, name, company').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
    supabase.rpc('expense_totals_by_currency', { p_month_start: monthStartIso }),
    supabase.rpc('project_expense_totals'),
    supabase.from('projects').select('id, name').is('deleted_at', null).order('name', { ascending: true }),
    supabase.from('invoice_balances').select('id', { count: 'exact', head: true }),
    supabase.from('payment_claims').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ])

  const recent = (recentRes.data ?? []) as unknown as {
    id: string
    number: string
    client_name: string | null
    status: string
    balance: number | string
    total: number | string
    issue_date: string
    project_id: string | null
    currency: string | null
  }[]

  // Money aggregates are bucketed per currency and shown with their own
  // symbols — never summed raw across currencies.
  const home = await homeCurrency(supabase, userId)

  const outstandingParts = ((outstandingRes.data ?? []) as { balance: number | string; currency: string | null }[]).map(
    (i) => ({ amount: Number(i.balance), currency: i.currency }),
  )
  const billedParts = ((billedRes.data ?? []) as { total: number | string; currency: string | null }[]).map((i) => ({
    amount: Number(i.total),
    currency: i.currency,
  }))

  const paymentParts = ((paymentsRes.data ?? []) as unknown as {
    amount: number | string
    invoice: { currency: string | null } | null
  }[]).map((p) => ({ amount: Number(p.amount), currency: p.invoice?.currency ?? 'PHP' }))

  const unbilledMinutes = (unbilledRes.data ?? []).reduce(
    (sum: number, e: { duration_minutes: number | null }) => sum + (e.duration_minutes ?? 0),
    0
  )
  const clientsCount = clientsRes.count ?? 0
  const activeProjects = projectsRes.count ?? 0
  const todayTodos = (todayTodosRes.data ?? []) as TodoRow[]
  const topProjects = (topProjectsRes.data ?? []) as unknown as ProjectRow[]
  const clientsList = (clientsListRes.data ?? []) as ClientRow[]
  const pendingClaims = pendingClaimsRes.count ?? 0

  const expenseMonthTotals = (expenseMonthRes.data ?? { month_total: {} }) as {
    month_total: Record<string, number | string>
  }
  const expensesThisMonthParts = Object.entries(expenseMonthTotals.month_total).map(([currency, amount]) => ({
    amount: Number(amount) || 0,
    currency,
  }))

  const [outstandingLabel, billedThisMonthLabel, collectedThisMonthLabel, expensesThisMonthLabel, netThisMonthLabel] =
    await Promise.all([
      moneyLabel(supabase, outstandingParts, home),
      moneyLabel(supabase, billedParts, home),
      moneyLabel(supabase, paymentParts, home),
      moneyLabel(supabase, expensesThisMonthParts, home),
      // Net is computed per currency first — collected minus expenses within
      // each currency — so the label stays honest even without FX rates.
      (async () => {
        const net = new Map<string, number>()
        for (const [currency, amount] of bucketByCurrency(paymentParts)) {
          net.set(currency, (net.get(currency) ?? 0) + amount)
        }
        for (const [currency, amount] of bucketByCurrency(expensesThisMonthParts)) {
          net.set(currency, (net.get(currency) ?? 0) - amount)
        }
        return moneyLabel(supabase, [...net.entries()].map(([currency, amount]) => ({ amount, currency })), home)
      })(),
    ])

  // Margin % needs a single comparable basis: both sides converted to home.
  const collectedHome = await bucketInHome(supabase, bucketByCurrency(paymentParts), home)
  const expensesHome = await bucketInHome(supabase, bucketByCurrency(expensesThisMonthParts), home)
  const netHome = collectedHome !== null && expensesHome !== null ? collectedHome - expensesHome : null
  const marginPercent =
    collectedHome !== null && collectedHome > 0 && netHome !== null
      ? formatPercent((netHome / collectedHome) * 100)
      : '—'

  const invoicedPartsByProject = new Map<string, MoneyPart[]>()
  for (const row of (projectInvoiceTotalsRes.data ?? []) as {
    project_id: string
    currency: string
    total: number | string
  }[]) {
    const list = invoicedPartsByProject.get(row.project_id) ?? []
    list.push({ amount: Number(row.total), currency: row.currency })
    invoicedPartsByProject.set(row.project_id, list)
  }
  const expensesPartsByProject = new Map<string, MoneyPart[]>()
  for (const row of (projectExpenseTotalsRes.data ?? []) as {
    project_id: string
    currency: string
    total: number | string
  }[]) {
    const list = expensesPartsByProject.get(row.project_id) ?? []
    list.push({ amount: Number(row.total), currency: row.currency })
    expensesPartsByProject.set(row.project_id, list)
  }

  const marginProjects = (
    await Promise.all(
      ((marginProjectsRes.data ?? []) as { id: string; name: string }[]).map(async (project) => {
        const invParts = invoicedPartsByProject.get(project.id) ?? []
        const expParts = expensesPartsByProject.get(project.id) ?? []
        if (invParts.length === 0 && expParts.length === 0) return null

        const invoicedBucket = bucketByCurrency(invParts)
        const expenseBucket = bucketByCurrency(expParts)
        const netParts = [...new Set([...invoicedBucket.keys(), ...expenseBucket.keys()])].map(
          (currency) => ({ currency, amount: (invoicedBucket.get(currency) ?? 0) - (expenseBucket.get(currency) ?? 0) }),
        )
        const [invoicedLabel, expensesLabel, netLabel, invoicedHome, netHomeProject] = await Promise.all([
          moneyLabel(supabase, invParts, home),
          moneyLabel(supabase, expParts, home),
          moneyLabel(supabase, netParts, home),
          bucketInHome(supabase, invoicedBucket, home),
          bucketInHome(supabase, bucketByCurrency(netParts), home),
        ])
        const pct =
          invoicedHome !== null && invoicedHome > 0 && netHomeProject !== null
            ? Math.min(100, Math.max(0, Math.round((netHomeProject / invoicedHome) * 1000) / 10))
            : null
        return {
          id: project.id,
          name: project.name,
          invoicedLabel,
          expensesLabel,
          netLabel,
          pct,
          hasBilling: invParts.length > 0,
          netNegative:
            netHomeProject !== null ? netHomeProject < 0 : netParts.length > 0 && netParts.every((p) => p.amount < 0),
          sortKey: invoicedHome ?? -1,
        }
      }),
    )
  )
    .filter((row): row is MarginProject & { sortKey: number } => row !== null)
    .sort((a, b) => b.sortKey - a.sortKey)

  if (clientsCount === 0 && (invoiceCountRes.count ?? 0) === 0) {
    return (
      <>
        <PageHeader title="Dashboard" description="Your clients, hours, and invoices at a glance." />
        <EmptyState
          title="Start with your first client"
          description="Add a client, create a project for them, then track time and turn it into an invoice. Here is the loop."
          actionHref="/clients/new"
          actionLabel="Add a client"
        />
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            { n: 1, t: 'Add a client', d: 'Their name, email, and company.' },
            { n: 2, t: 'Run a project', d: 'Set an hourly or fixed rate and add tasks.' },
            { n: 3, t: 'Invoice and get paid', d: 'Bill tracked hours or a fixed fee, then record payments.' },
          ].map((step) => (
            <li key={step.n} className={`${card} p-5`}>
              <span
                className={`${display.className} flex h-8 w-8 items-center justify-center rounded-control bg-ink text-small font-bold text-white`}
              >
                {step.n}
              </span>
              <h3 className="mt-3 text-body font-semibold text-ink">{step.t}</h3>
              <p className="mt-1 text-small leading-relaxed text-ink-2">{step.d}</p>
            </li>
          ))}
        </ol>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Dashboard" description="Your clients, hours, and invoices at a glance.">
        <Link href="/invoices/new" className={`${btnPrimary} ${focus}`}>
          New Invoice
        </Link>
        <Link href="/time" className={`${btnSecondary} ${focus}`}>
          Log Time
        </Link>
      </PageHeader>

      {pendingClaims > 0 && (
        <Link
          href="/invoices"
          className={`${card} mb-4 flex items-center justify-between gap-3 px-5 py-3.5 text-small hover:bg-canvas ${focus}`}
        >
          <span className="font-medium text-ink">
            {pendingClaims} payment{pendingClaims === 1 ? '' : 's'} to review
          </span>
          <span className="font-semibold text-sprout-deep">Review &rarr;</span>
        </Link>
      )}

      {/* One panel, four figures, hairlines between them: fewer containers than
          four separate cards, and the numbers line up as a column would. */}
      <section className={`${card} overflow-hidden`}>
        <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
          <LedgerCell label="Outstanding" value={outstandingLabel} hint="Sent and partly paid" />
          <LedgerCell label="Billed this Month" value={billedThisMonthLabel} />
          <LedgerCell label="Collected this Month" value={collectedThisMonthLabel} />
          <LedgerCell
            label="Unbilled Hours"
            value={hoursFromMinutes(unbilledMinutes)}
            hint={`${activeProjects} active project${activeProjects === 1 ? '' : 's'}`}
          />
        </dl>
      </section>

      <section className="mt-10">
        <h2 className={`${display.className} mb-4 text-title font-extrabold tracking-tight text-ink`}>
          Business Health
        </h2>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* The month's profit as one statement — collected, expenses, net,
              margin — rather than four more cards repeating the strip. */}
          <div className={`${card} self-start lg:col-span-1`}>
            <div className={panelHeader}>
              <h3 className={panelTitle}>This month</h3>
              <Link href="/expenses" className={`text-small font-medium text-sprout-deep hover:underline ${focus}`}>
                Expenses
              </Link>
            </div>
            <dl className="divide-y divide-line">
              <HealthRow label="Collected" value={collectedThisMonthLabel} tone="sprout" />
              <HealthRow label="Expenses" value={expensesThisMonthLabel} />
              <HealthRow
                label="Net"
                value={netThisMonthLabel}
                tone={netHome !== null && netHome < 0 ? 'danger' : 'ink'}
                hint={netHome !== null && netHome < 0 ? 'Spending more than you collect' : 'Collected minus expenses'}
              />
              <HealthRow
                label="Margin"
                value={marginPercent}
                hint={collectedHome !== null && collectedHome > 0 ? 'Net against collected' : undefined}
              />
            </dl>
          </div>

          <div className={`${card} overflow-hidden lg:col-span-2`}>
            <div className={panelHeader}>
              <h3 className={panelTitle}>Margin by Project</h3>
              <Link href="/projects" className={`text-small font-medium text-sprout-deep hover:underline ${focus}`}>
                All Projects
              </Link>
            </div>
            {marginProjects.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className={tableHead}>
                    <tr>
                      <th className={th}>Project</th>
                      <th className={`${th} text-right`}>Invoiced</th>
                      <th className={`${th} text-right`}>Expenses</th>
                      <th className={`${th} text-right`}>Net</th>
                      <th className={th}>Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {marginProjects.map((project) => (
                      <tr key={project.id} className={rowHover}>
                        <td className="px-5 py-3.5 font-medium">
                          <Link
                            href={`/projects/${project.id}`}
                            className={`text-sprout-deep hover:underline ${focus}`}
                          >
                            {project.name}
                          </Link>
                        </td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{project.invoicedLabel}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{project.expensesLabel}</td>
                        <td
                          className={`px-5 py-3.5 text-right font-medium tabular-nums ${
                            project.netNegative ? 'text-danger' : ''
                          }`}
                        >
                          {project.netLabel}
                        </td>
                        <td className="px-5 py-3.5">
                          {!project.hasBilling ? (
                            <span className="text-meta text-ink-4">No billings</span>
                          ) : project.pct === null ? (
                            <span className="text-meta text-ink-4">Mixed currencies</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-line">
                                <div
                                  className={`animate-bar-in h-full rounded-full ${
                                    project.netNegative ? 'bg-mango' : 'bg-sprout'
                                  }`}
                                  style={{ width: `${project.pct}%` }}
                                />
                              </div>
                              <span className="text-meta tabular-nums text-ink-3">{project.pct}%</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-5 py-8 text-center text-small text-ink-3">
                No billings yet — margins appear once a project has an invoice or an expense.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className={`${card} mt-10 overflow-hidden`}>
        <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
          <Panel title="Today's To-Dos" href="/focus">
            {todayTodos.length === 0 ? (
              <p className="text-small text-ink-3">Nothing due today.</p>
            ) : (
              <ul className="space-y-2">
                {todayTodos.map((todo) => (
                  <li key={todo.id} className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        todo.completed_at ? 'border-sprout bg-sprout text-white' : 'border-line-strong'
                      }`}
                    >
                      {todo.completed_at && (
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m5 13 4 4L19 7" />
                        </svg>
                      )}
                    </span>
                    <span
                      className={`min-w-0 flex-1 truncate text-small ${
                        todo.completed_at ? 'text-ink-4 line-through' : 'text-ink'
                      }`}
                    >
                      {todo.title}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Projects" href="/projects">
            {topProjects.length === 0 ? (
              <p className="text-small text-ink-3">No projects yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {topProjects.map((project) => (
                  <li key={project.id} className="flex items-center justify-between gap-2">
                    <Link
                      href={`/projects/${project.id}`}
                      className={`min-w-0 flex-1 truncate text-small font-medium hover:underline ${focus}`}
                    >
                      {project.name}
                    </Link>
                    {project.client?.name && (
                      <Link
                        href={`/clients/${project.client.id}`}
                        className="shrink-0 text-meta text-ink-3 underline-offset-2 hover:text-sprout-deep hover:underline"
                      >
                        {project.client.name}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Clients" href="/clients">
            {clientsList.length === 0 ? (
              <p className="text-small text-ink-3">No clients yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {clientsList.map((client) => (
                  <li key={client.id} className="flex items-center justify-between gap-2">
                    <Link
                      href={`/clients/${client.id}`}
                      className={`min-w-0 flex-1 truncate text-small font-medium hover:underline ${focus}`}
                    >
                      {client.name}
                    </Link>
                    {client.company && (
                      <span className="max-w-[50%] shrink-0 truncate text-meta text-ink-3">
                        {client.company}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </section>

      <div className="mt-10">
        <div className="mb-4 flex items-end justify-between gap-4">
          <h2 className={`${display.className} text-title font-extrabold tracking-tight text-ink`}>Recent Invoices</h2>
          <Link href="/invoices" className={`text-small font-medium text-sprout-deep hover:underline ${focus}`}>
            View All
          </Link>
        </div>

        {recent.length === 0 ? (
          <div className={`${card} p-8 text-center text-small text-ink-3`}>
            No invoices yet. Track some time, then create your first invoice.
          </div>
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Invoice</th>
                    <th className={th}>Client</th>
                    <th className={th}>Issued</th>
                    <th className={th}>Status</th>
                    <th className={`${th} text-right`}>Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recent.map(
                    (inv: {
                      id: string
                      number: string
                      client_name: string | null
                      issue_date: string
                      status: string
                      total: string | number
                      currency: string | null
                    }) => (
                      <tr key={inv.id} className={rowHover}>
                        <td className="px-5 py-3.5 font-semibold">
                          <Link href={`/invoices/${inv.id}`} className={`text-sprout-deep hover:underline ${focus}`}>
                            {inv.number}
                          </Link>
                        </td>
                        <td className="px-5 py-3.5 text-ink-2">{inv.client_name ?? '—'}</td>
                        <td className="px-5 py-3.5 tabular-nums text-ink-3">{formatDate(inv.issue_date)}</td>
                        <td className="px-5 py-3.5">
                          <StatusBadge status={inv.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(Number(inv.total), inv.currency ?? 'PHP')}</td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
