import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { ListSearch } from '@/components/ui/list-search'
import { Pagination } from '@/components/ui/pagination'
import { formatDate } from '@/lib/format'
import { monthKey, monthLabel } from '@/lib/period'
import { sanitizeSearch } from '@/lib/search'
import { clampedPage, pageCount, pageRange, parsePage, listHref } from '@/lib/pagination'
import { btnSecondary, card, focus } from '@/lib/ui'
import { aiConfigured } from '@/lib/ai/provider'
import { summarizeStandups } from '../../actions'
import { SummarizeCard } from '../summarize-card'
import type { StandupEntry } from '../../standup-panel'

export const metadata: Metadata = {
  title: 'Stand-Up History · WorkSprout',
}

type StandupFieldKey = 'yesterday' | 'today_plan' | 'blockers'

const FIELDS: { key: StandupFieldKey; label: string }[] = [
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'today_plan', label: 'Today' },
  { key: 'blockers', label: 'Blockers' },
]

export default async function StandupHistoryPage({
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

  const base = supabase
    .from('standups')
    .select('id, day, yesterday, today_plan, blockers', { count: 'exact' })
  const matching = q
    ? base.or(`yesterday.ilike.%${q}%,today_plan.ilike.%${q}%,blockers.ilike.%${q}%`)
    : base

  const { data, count } = await matching.order('day', { ascending: false }).range(from, to)

  const entries = (data ?? []) as StandupEntry[]
  const total = count ?? 0
  const pages = pageCount(total)
  if (total > 0 && page > pages) {
    redirect(listHref('/focus/standup/history', { q }, clampedPage(page, pages)))
  }

  // Newest-first rows group cleanly by month, matching the expenses layout.
  const months = new Map<string, StandupEntry[]>()
  for (const entry of entries) {
    const key = monthKey(entry.day)
    const list = months.get(key) ?? []
    list.push(entry)
    months.set(key, list)
  }

  const showSearch = total > 0 || q !== ''

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Focus"
        title="Stand-Up History"
        description="Every past stand-up, newest first — searchable and open to edit."
      >
        <Link
          href="/focus/standup"
          className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          Stand-Up
        </Link>
      </PageHeader>

      {aiConfigured() && (
        <div className="mb-6">
          <SummarizeCard action={summarizeStandups} />
        </div>
      )}

      {showSearch && (
        <div className="mb-4">
          <ListSearch
            action="/focus/standup/history"
            q={q}
            placeholder="Search yesterday, today, or blockers"
          />
        </div>
      )}

      {total === 0 ? (
        q ? (
          <div className={`${card} p-6 text-center text-sm text-ink-3`}>
            No stand-ups match “{q}”.{' '}
            <Link
              href="/focus/standup/history"
              className={`font-medium text-sprout-deep hover:underline ${focus}`}
            >
              Clear Search
            </Link>
          </div>
        ) : (
          <div className={`${card} p-6 text-center text-sm text-ink-3`}>
            No stand-ups yet. Write today&apos;s on the stand-up page and it&apos;ll show up here.
          </div>
        )
      ) : (
        <div className={`${card} divide-y divide-line overflow-hidden`}>
          {Array.from(months.entries()).map(([key, rows]) => (
            <div key={key}>
              <p className="bg-canvas px-5 py-2.5 text-meta font-medium text-ink-3">
                {monthLabel(key)}
                <span className="ml-3 font-normal tabular-nums">
                  {rows.length} {rows.length === 1 ? 'stand-up' : 'stand-ups'}
                </span>
              </p>
              <ul className="divide-y divide-line">
                {rows.map((entry) => (
                  <li key={entry.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-ink">{formatDate(entry.day)}</p>
                      <Link
                        href={`/focus/standup?day=${entry.day}`}
                        className={`${btnSecondary} shrink-0 px-2.5! py-1! text-xs ${focus}`}
                      >
                        Open
                      </Link>
                    </div>
                    <dl className="mt-1.5 space-y-1 text-xs text-ink-2">
                      {FIELDS.map(
                        (field) =>
                          entry[field.key] && (
                            <div key={field.key}>
                              <dt className="inline font-semibold text-ink-3">
                                {field.label}:{' '}
                              </dt>
                              <dd className="inline whitespace-pre-wrap">{entry[field.key]}</dd>
                            </div>
                          ),
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Pagination page={page} pages={pages} basePath="/focus/standup/history" params={{ q }} />
        </div>
      )}
    </div>
  )
}
