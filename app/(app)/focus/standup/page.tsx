import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { manilaToday } from '@/lib/format'
import { PageHeader } from '@/components/ui/page-header'
import { btnSecondary, focus } from '@/lib/ui'
import { deleteStandup, saveStandup } from '../actions'
import { StandupPanel, type StandupEntry } from '../standup-panel'

export const metadata: Metadata = {
  title: 'Stand-Up · WorkSprout',
}

export default async function FocusStandupPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>
}) {
  const { day: rawDay } = await searchParams
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const today = manilaToday()
  // Deep links from the history page open that day's entry; anything unusable
  // or in the future falls back to today.
  const dayParam =
    rawDay && /^\d{4}-\d{2}-\d{2}$/.test(rawDay) && rawDay <= today ? rawDay : undefined

  const { data } = await supabase
    .from('standups')
    .select('id, day, yesterday, today_plan, blockers')
    .order('day', { ascending: false })
    .limit(90)

  const entries = (data ?? []) as StandupEntry[]

  return (
    <>
      <PageHeader
        eyebrow="Focus"
        title="Stand-Up"
        description="Yesterday, today, blockers — saved automatically as you write."
      >
        <Link
          href="/focus"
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
          Focus
        </Link>
        <Link
          href="/focus/standup/history"
          className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ink-3"
          >
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          History
        </Link>
      </PageHeader>

      <StandupPanel
        today={today}
        initialDay={dayParam}
        entries={entries}
        saveAction={saveStandup}
        deleteAction={deleteStandup}
      />
    </>
  )
}
