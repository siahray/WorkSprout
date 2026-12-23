import { Fragment } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { CountUpValue } from '@/components/ui/count-up'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { EmptyState } from '@/components/ui/empty-state'
import { ListSearch } from '@/components/ui/list-search'
import { Pagination } from '@/components/ui/pagination'
import { AddExpenseDialog } from './add-expense-dialog'
import { EditExpenseDialog } from './edit-expense-dialog'
import { ReceiptsDialog } from './receipts-dialog'
import { deleteExpense } from './actions'
import type { Attachment } from '@/lib/attachments'
import { categoryBadge } from '@/lib/expenses'
import { clampedPage, pageCount, pageRange, parsePage, listHref } from '@/lib/pagination'
import { monthKey, monthLabel } from '@/lib/period'
import { sanitizeSearch } from '@/lib/search'
import { formatDate, money, nowDateInput } from '@/lib/format'
import { homeCurrency, moneyLabel } from '@/lib/fx'
import { btnGhost, btnPrimary, btnSecondary, card, focus, rowHover, tableHead, th } from '@/lib/ui'
import { display } from '@/lib/fonts'

export const metadata: Metadata = {
  title: 'Expenses · WorkSprout',
}

type ExpenseRow = {
  id: string
  description: string
  category: string
  amount: number | string
  currency: string | null
  spent_on: string
  note: string | null
  project_id: string | null
  project: { id: string; name: string } | null
  recurring: boolean
  recurring_cadence: string | null
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>
}) {
  const { q: rawQ, page: rawPage } = await searchParams
  const q = sanitizeSearch(rawQ)
  const page = parsePage(rawPage)
  const { from, to } = pageRange(page)

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const expenseQuery = supabase
    .from('expenses')
    .select('id, description, category, amount, currency, spent_on, note, project_id, recurring, recurring_cadence, project:projects(id, name)', {
      count: 'exact',
    })
  const matching = q
    ? expenseQuery.or(`description.ilike.%${q}%,note.ilike.%${q}%,category.ilike.%${q}%`)
    : expenseQuery

  const [expensesRes, projectsRes, totalsRes] = await Promise.all([
    matching
      .order('spent_on', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to),
    supabase.from('projects').select('id, name').is('deleted_at', null).order('name', { ascending: true }),
    // Headline numbers are summed in the database: the page only sees one
    // slice of rows now, and "Total recorded" still has to be all-time.
    supabase.rpc('expense_totals_by_currency', { p_month_start: `${monthKey(nowDateInput())}-01` }),
  ])

  const expenses = (expensesRes.data ?? []) as unknown as ExpenseRow[]
  const total = expensesRes.count ?? 0
  const pages = pageCount(total)
  // ?page=999 on a 3-page list lands on page 3 instead of an empty table.
  if (total > 0 && page > pages) {
    redirect(listHref('/expenses', { q }, clampedPage(page, pages)))
  }
  const stats = (totalsRes.data ?? { total: {}, entries: 0, month_total: {} }) as {
    total: Record<string, number | string>
    entries: number
    month_total: Record<string, number | string>
  }
  const home = await homeCurrency(supabase, claimsData.claims.sub)
  const toParts = (bucket: Record<string, number | string>) =>
    Object.entries(bucket).map(([currency, amount]) => ({ amount: Number(amount) || 0, currency }))
  const [monthTotalLabel, totalLabel] = await Promise.all([
    moneyLabel(supabase, toParts(stats.month_total), home),
    moneyLabel(supabase, toParts(stats.total), home),
  ])
  const projects = (projectsRes.data ?? []) as { id: string; name: string }[]
  // The box is pointless on an empty account — unless the search is what
  // emptied it, in which case the box is the way out.
  const showSearch = total > 0 || q !== ''

  // Receipts for the rows on this page, grouped per expense for the row dialogs.
  const expenseIds = expenses.map((expense) => expense.id)
  const receiptsRes = expenseIds.length
    ? await supabase
        .from('attachments')
        .select('id, expense_id, name, path, mime_type, size_bytes, created_at')
        .in('expense_id', expenseIds)
        .order('created_at', { ascending: false })
    : { data: [] }
  const receiptsByExpense = new Map<string, Attachment[]>()
  for (const attachment of (receiptsRes.data ?? []) as unknown as (Attachment & { expense_id: string })[]) {
    const list = receiptsByExpense.get(attachment.expense_id) ?? []
    list.push(attachment)
    receiptsByExpense.set(attachment.expense_id, list)
  }

  // Expenses arrive newest-first, so insertion order gives newest month first.
  const months = new Map<string, ExpenseRow[]>()
  for (const expense of expenses) {
    const key = monthKey(expense.spent_on)
    const list = months.get(key) ?? []
    list.push(expense)
    months.set(key, list)
  }
  const monthSections = await Promise.all(
    Array.from(months.entries()).map(async ([key, rows]) => ({
      key,
      rows,
      label: await moneyLabel(
        supabase,
        rows.map((e) => ({ amount: Number(e.amount), currency: e.currency })),
        home,
      ),
    })),
  )

  return (
    <>
      <PageHeader
        eyebrow="Financials"
        title="Expenses"
        description="Subscriptions, internet, and hardware — the real cost of running your business."
      >
        {total > 0 && (
          <Link
            href={q ? `/expenses/export?q=${encodeURIComponent(q)}` : '/expenses/export'}
            className={`${btnSecondary} ${focus}`}
          >
            Export CSV
          </Link>
        )}
        <AddExpenseDialog projects={projects} defaultCurrency={home} />
      </PageHeader>

      <div className={`${card} grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0`}>
        <div className="p-5">
          <p className="text-meta font-medium text-ink-3">This Month</p>
          <p className={`${display.className} mt-2 text-2xl font-extrabold leading-none tabular-nums`}>
            <CountUpValue value={monthTotalLabel} />
          </p>
        </div>
        <div className="p-5">
          <p className="text-meta font-medium text-ink-3">Entries</p>
          <p className={`${display.className} mt-2 text-2xl font-extrabold leading-none tabular-nums`}>
            <CountUpValue value={String(stats.entries)} />
          </p>
        </div>
        <div className="p-5">
          <p className="text-meta font-medium text-ink-3">Total Recorded</p>
          <p className={`${display.className} mt-2 text-2xl font-extrabold leading-none tabular-nums`}>
            <CountUpValue value={totalLabel} />
          </p>
        </div>
      </div>

      {showSearch && (
        <ListSearch action="/expenses" q={q} placeholder="Description, note, or category" className="mt-6" />
      )}

      <div className={showSearch ? 'mt-4' : 'mt-8'}>
        {total === 0 && q ? (
          <EmptyState
            title="No expenses match"
            description={`Nothing here matches “${q}”. Try a different description, note, or category.`}
          >
            <Link href="/expenses" className={`mt-6 ${btnSecondary} ${focus}`}>
              Clear Search
            </Link>
          </EmptyState>
        ) : total === 0 ? (
          <div className={`${card} flex flex-col items-center gap-4 p-10 text-center`}>
            <div className="text-sm text-ink-2">
              No expenses yet. Log your first subscription or purchase — it feeds the business health numbers on
              the dashboard.
            </div>
            <AddExpenseDialog
              projects={projects}
              defaultCurrency={home}
              label="Add your first expense"
              className={`${btnPrimary} ${focus}`}
            />
          </div>
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Description</th>
                    <th className={th}>Category</th>
                    <th className={th}>Project</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {monthSections.map(({ key, rows, label }) => {
                    return (
                      <Fragment key={key}>
                        <tr className="bg-canvas">
                          <th colSpan={6} className="px-5 py-2.5 text-left">
                            <span className="text-meta font-medium text-ink-3">
                              {monthLabel(key)}
                            </span>
                            <span className="ml-3 text-xs font-normal tabular-nums text-ink-3">
                              {rows.length} {rows.length === 1 ? 'expense' : 'expenses'} · {label}
                            </span>
                          </th>
                        </tr>
                        {rows.map((expense) => (
                          <tr key={expense.id} className={rowHover}>
                            <td className="px-5 py-3.5 whitespace-nowrap text-ink-2">
                              {formatDate(expense.spent_on)}
                            </td>
                            <td className="px-5 py-3.5">
                              <span className="font-medium text-ink">{expense.description}</span>
                              {expense.recurring && (
                                <span className="ml-2 rounded-full bg-sprout-wash px-2 py-0.5 align-middle text-[11px] font-medium text-sprout-deep">
                                  ↻ {expense.recurring_cadence}
                                </span>
                              )}
                              {expense.note && (
                                <span className="block text-xs text-ink-3">{expense.note}</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              <span className={categoryBadge(expense.category)}>{expense.category}</span>
                            </td>
                            <td className="px-5 py-3.5 text-ink-2">
                              {expense.project ? (
                                <Link href={`/projects/${expense.project.id}`} className="underline-offset-2 hover:text-sprout-deep hover:underline">
                                  {expense.project.name}
                                </Link>
                              ) : (
                                'Overhead'
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right tabular-nums">{money(expense.amount, expense.currency ?? 'PHP')}</td>
                            <td className="px-5 py-3.5 text-right">
                              <span className="flex items-center justify-end gap-1">
                                <ReceiptsDialog
                                  expenseId={expense.id}
                                  description={expense.description}
                                  attachments={receiptsByExpense.get(expense.id) ?? []}
                                />
                                <EditExpenseDialog
                                  expense={{
                                    id: expense.id,
                                    currency: expense.currency,
                                    description: expense.description,
                                    category: expense.category,
                                    amount: expense.amount,
                                    spent_on: expense.spent_on,
                                    note: expense.note,
                                    project_id: expense.project_id,
                                    recurring: expense.recurring,
                                    recurring_cadence: expense.recurring_cadence,
                                  }}
                                  projects={projects}
                                  defaultCurrency={home}
                                />
                                <ConfirmAction
                                  action={deleteExpense}
                                  id={expense.id}
                                  message={`Delete "${expense.description}"? This cannot be undone.`}
                                  className={`${btnGhost} px-2.5! py-1.5! text-xs text-danger hover:bg-danger-wash`}
                                >
                                  Delete
                                </ConfirmAction>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pages={pages} basePath="/expenses" params={{ q }} />
          </div>
        )}
      </div>
    </>
  )
}
