import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { PLAN_LABELS, PLAN_LIMITS, resolvePlan, type Plan } from '@/lib/plans'
import {
  PAID_PLANS,
  paddleClientToken,
  paddleConfigured,
  paddleJsEnvironment,
  paddlePriceIdForPlan,
} from '@/lib/paddle-config'
import { SettingsSubpage } from '../settings-shell'
import { CheckoutButton, ManageBillingButton } from './checkout-buttons'

export const metadata: Metadata = {
  title: 'Plan & Billing · WorkSprout',
}

const PLAN_BLURBS: Record<Plan, string> = {
  sprout: 'Try the core loop — time tracking, tasks, notes, expenses, and a few clients and invoices.',
  seedling: 'Get paid — quotations, client portal, payment collection, and recurring billing.',
  sapling: 'Run the business — WorkSprout inbox, multi-currency, AI features, and custom automations.',
  tree: 'Integrate & scale — API, webhooks, white-label portal, and dedicated support.',
}

const PLAN_PRICES: Partial<Record<Plan, string>> = {
  seedling: '$12',
  sapling: '$29',
  tree: '$79',
}

const STATUS_LABELS: Record<string, string> = {
  trialing: 'Free trial',
  active: 'Active',
  past_due: 'Payment issue',
  paused: 'Paused',
  canceled: 'Canceled',
}

export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>
}) {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const [{ checkout }, plan, { data: subscription }] = await Promise.all([
    searchParams,
    resolvePlan(supabase, userId),
    supabase
      .from('subscriptions')
      .select('plan, status, current_period_end, cancel_at_period_end')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const limits = PLAN_LIMITS[plan]
  const billingLive = paddleConfigured()
  const clientToken = paddleClientToken()
  const hasLiveSubscription = Boolean(
    subscription && ['trialing', 'active', 'past_due', 'paused'].includes(subscription.status),
  )
  const periodEnd = subscription?.current_period_end
    ? new Date(subscription.current_period_end).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null

  return (
    <SettingsSubpage
      group="Account"
      title="Plan & Billing"
      description="Your WorkSprout plan and what it includes."
    >
      <div className="space-y-6">
        {checkout === 'success' && (
          <div className={`${card} border-sprout/40 bg-sprout-wash p-4 text-sm text-sprout-deep`}>
            Thanks for subscribing! Your plan activates as soon as Paddle confirms the
            subscription — this usually takes a few seconds. Refresh if it doesn&apos;t show
            yet.
          </div>
        )}

        <section className={`${card} space-y-5 p-6`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-meta font-medium text-ink-3">Current plan</p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{PLAN_LABELS[plan]}</h2>
              <p className="mt-2 max-w-md text-sm text-ink-2">{PLAN_BLURBS[plan]}</p>
            </div>
            {subscription?.status && (
              <span className="rounded-full bg-sprout-wash px-3 py-1 text-meta font-semibold text-sprout-deep">
                {STATUS_LABELS[subscription.status] ?? subscription.status}
              </span>
            )}
          </div>

          {subscription?.status && periodEnd && (
            <p className="border-t border-line pt-4 text-sm text-ink-2">
              {subscription.cancel_at_period_end
                ? `Your subscription ends on ${periodEnd} — you keep ${PLAN_LABELS[plan]} until then.`
                : subscription.status === 'trialing'
                  ? `Your free trial ends on ${periodEnd}.`
                  : `Renews on ${periodEnd}.`}
            </p>
          )}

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

          {hasLiveSubscription && (
            <div className="border-t border-line pt-5">
              <ManageBillingButton />
              <p className="mt-2 text-meta text-ink-3">
                Paddle hosts the billing portal — update your card, download invoices, or
                change/cancel your plan there.
              </p>
            </div>
          )}
        </section>

        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Plans</h2>
            <p className="mt-1 text-sm text-ink-2">
              {billingLive
                ? 'Every paid plan starts with a 14-day free trial — card required, cancel anytime.'
                : 'Paid plans launch soon — billing is being connected. Everything below shows what each tier includes.'}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Sprout — free base plan */}
            <div className={`${card} flex flex-col p-5 ${plan === 'sprout' ? 'ring-2 ring-sprout' : ''}`}>
              <h3 className="font-bold">{PLAN_LABELS.sprout}</h3>
              <p className="mt-1 text-2xl font-extrabold">$0</p>
              <p className="mt-2 flex-1 text-sm text-ink-2">{PLAN_BLURBS.sprout}</p>
              <p className="mt-4 text-meta font-semibold text-ink-3">
                {plan === 'sprout' ? 'Your plan' : 'Free forever'}
              </p>
            </div>

            {PAID_PLANS.map((paidPlan) => {
              const priceId = paddlePriceIdForPlan(paidPlan)
              const isCurrent = plan === paidPlan
              return (
                <div
                  key={paidPlan}
                  className={`${card} flex flex-col p-5 ${isCurrent ? 'ring-2 ring-sprout' : ''}`}
                >
                  <h3 className="font-bold">{PLAN_LABELS[paidPlan]}</h3>
                  <p className="mt-1 text-2xl font-extrabold">
                    {PLAN_PRICES[paidPlan]}
                    <span className="text-sm font-medium text-ink-3">/mo</span>
                  </p>
                  <p className="mt-2 flex-1 text-sm text-ink-2">{PLAN_BLURBS[paidPlan]}</p>
                  <div className="mt-4">
                    {isCurrent ? (
                      <span className="text-meta font-semibold text-sprout-deep">Current plan</span>
                    ) : billingLive && clientToken && priceId && !hasLiveSubscription ? (
                      <CheckoutButton
                        plan={paidPlan}
                        clientToken={clientToken}
                        paddleEnvironment={paddleJsEnvironment()}
                      />
                    ) : hasLiveSubscription ? (
                      <span className="text-meta text-ink-3">
                        Switch via Manage billing
                      </span>
                    ) : (
                      <span className="text-meta text-ink-3">Coming soon</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </SettingsSubpage>
  )
}
