import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { PLAN_LABELS, PLAN_LIMITS, resolvePlan, type Plan } from '@/lib/plans'
import { SettingsSubpage } from '../settings-shell'

export const metadata: Metadata = {
  title: 'Plan & Billing · WorkSprout',
}

const PLAN_BLURBS: Record<Plan, string> = {
  sprout: 'Try the core loop — time tracking, tasks, notes, expenses, and a few clients and invoices.',
  seedling: 'Get paid — quotations, client portal, payment collection, and recurring billing.',
  sapling: 'Run the business — WorkSprout inbox, multi-currency, AI features, and custom automations.',
  tree: 'Integrate & scale — API, webhooks, white-label portal, and dedicated support.',
}

export default async function BillingSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const plan = await resolvePlan(supabase, userId)
  const limits = PLAN_LIMITS[plan]

  return (
    <SettingsSubpage
      group="Account"
      title="Plan & Billing"
      description="Your WorkSprout plan and what it includes."
    >
      <div className="space-y-6">
        <section className={`${card} space-y-5 p-6`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-meta font-medium text-ink-3">Current plan</p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{PLAN_LABELS[plan]}</h2>
              <p className="mt-2 max-w-md text-sm text-ink-2">{PLAN_BLURBS[plan]}</p>
            </div>
            <span className="rounded-full bg-sprout-wash px-3 py-1 text-meta font-semibold text-sprout-deep">
              Beta access
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-4 border-t border-line pt-5 sm:grid-cols-4">
            <div>
              <dt className="text-meta font-medium text-ink-3">Clients</dt>
              <dd className="mt-1 text-body font-semibold text-ink">
                {limits.clients === null ? 'Unlimited' : limits.clients}
              </dd>
            </div>
            <div>
              <dt className="text-meta font-medium text-ink-3">Active projects</dt>
              <dd className="mt-1 text-body font-semibold text-ink">
                {limits.activeProjects === null ? 'Unlimited' : limits.activeProjects}
              </dd>
            </div>
            <div>
              <dt className="text-meta font-medium text-ink-3">Invoices</dt>
              <dd className="mt-1 text-body font-semibold text-ink">
                {limits.invoices === null ? 'Unlimited' : limits.invoices}
              </dd>
            </div>
            <div>
              <dt className="text-meta font-medium text-ink-3">Seats</dt>
              <dd className="mt-1 text-body font-semibold text-ink">
                {limits.seats === null ? 'Unlimited' : limits.seats}
              </dd>
            </div>
          </dl>
        </section>

        <section className={`${card} space-y-3 p-6`}>
          <h2 className="text-lg font-bold tracking-tight">Billing</h2>
          <p className="text-sm text-ink-2">
            Paid plans launch soon. While the beta runs, every account has full access to all
            features — nothing is charged and no card is required. When billing goes live we&apos;ll
            give beta users a generous head start before any plan limits apply.
          </p>
        </section>
      </div>
    </SettingsSubpage>
  )
}
