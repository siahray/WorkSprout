'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createCheckoutTransaction, createPortalSessionUrl } from '@/lib/paddle'
import {
  PAID_PLANS,
  paddleConfigured,
  paddlePriceIdForPlan,
} from '@/lib/paddle-config'
import { PLANS, type Plan } from '@/lib/plans'
import { logError } from '@/lib/log'
import type { FormState } from '@/lib/validation'

// Billing actions for the Plan & Billing settings page. Checkout runs through
// Paddle's overlay (Paddle.js) — these actions only mint the transaction id
// and portal links server-side so PADDLE_API_KEY never reaches the browser.

const LIVE_SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'paused']

type BillingContext = {
  userId: string
  supabase: Awaited<ReturnType<typeof createClient>>
}

async function billingContext(): Promise<BillingContext | { error: string }> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }
  return { userId, supabase }
}

function isPaidPlan(plan: string): plan is Plan {
  return (PAID_PLANS as string[]).includes(plan)
}

// Latest subscription row for portal links and "already subscribed" checks.
// Read via the user-scoped client — RLS limits it to the caller's rows.
async function latestSubscription(
  supabase: BillingContext['supabase'],
  userId: string,
) {
  const { data } = await supabase
    .from('subscriptions')
    .select('paddle_subscription_id, paddle_customer_id, status, plan')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data
}

export async function createCheckoutTransactionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState & { transactionId?: string }> {
  const ctx = await billingContext()
  if ('error' in ctx) return { error: ctx.error }

  const plan = String(formData.get('plan') ?? '')
  if (!isPaidPlan(plan) || !PLANS.includes(plan)) {
    return { error: 'Unknown plan.' }
  }
  if (!paddleConfigured()) {
    return { error: 'Billing is not configured yet — check back soon.' }
  }

  const existing = await latestSubscription(ctx.supabase, ctx.userId)
  if (existing && LIVE_SUBSCRIPTION_STATUSES.includes(existing.status)) {
    return {
      error:
        'You already have a subscription — use Manage billing to change plans instead.',
    }
  }

  const priceId = paddlePriceIdForPlan(plan)
  if (!priceId) return { error: 'That plan is not available for checkout yet.' }

  try {
    const transaction = await createCheckoutTransaction({
      priceId,
      userId: ctx.userId,
    })
    return { ok: 'Checkout ready.', transactionId: transaction.id }
  } catch (error) {
    logError('paddle checkout transaction failed', {
      userId: ctx.userId,
      plan,
      error: error instanceof Error ? error.message : String(error),
    })
    return { error: 'Could not start checkout — please try again.' }
  }
}

export async function createBillingPortalLinkAction(): Promise<{
  url?: string
  error?: string
}> {
  const ctx = await billingContext()
  if ('error' in ctx) return { error: ctx.error }

  const subscription = await latestSubscription(ctx.supabase, ctx.userId)
  if (!subscription?.paddle_customer_id) {
    return { error: 'No billing account found yet.' }
  }
  if (!process.env.PADDLE_API_KEY?.trim()) {
    return { error: 'Billing is not configured yet — check back soon.' }
  }

  let url: string
  try {
    url = await createPortalSessionUrl({
      customerId: subscription.paddle_customer_id,
      subscriptionIds: subscription.paddle_subscription_id
        ? [subscription.paddle_subscription_id]
        : [],
    })
  } catch (error) {
    logError('paddle portal session failed', {
      userId: ctx.userId,
      error: error instanceof Error ? error.message : String(error),
    })
    return { error: 'Could not open billing portal — please try again.' }
  }
  // Outside the try — redirect() throws and must not be swallowed.
  redirect(url)
}
