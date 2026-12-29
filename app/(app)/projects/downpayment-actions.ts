'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { claimFormSubmission, releaseFormClaim, storeFormResponse } from '@/lib/form-idempotency'
import { coerceTaxes, round2 } from '@/lib/tax'
import { manilaToday } from '@/lib/format'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { isUuid, text, type FormState } from '@/lib/validation'

const DOWN_PAYMENT_PERCENTS = [25, 50, 75] as const

// Ask the client for a deposit before work starts. Creates a draft invoice
// for the chosen percentage of the project's price — the freelancer reviews
// and sends it through the normal invoice flow, so taxes, currency, payment
// links, and the portal all behave exactly like a hand-built invoice.
export async function requestDownPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const percent = Number(text(formData, 'percent'))
  const submissionKey = text(formData, 'submission_key')

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!DOWN_PAYMENT_PERCENTS.includes(percent as (typeof DOWN_PAYMENT_PERCENTS)[number])) {
    return { error: 'Choose a down payment of 25%, 50%, or 75%.' }
  }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: project } = await supabase
    .from('projects')
    .select('id, name, client_id, fixed_rate, service_rate_id, client:clients(id, archived_at)')
    .eq('id', projectId)
    .maybeSingle()

  const client = project?.client as unknown as { id: string; archived_at: string | null } | null
  if (!project || !client) return { error: 'That project could not be found.' }
  if (client.archived_at) return { error: 'That client is archived — restore them first.' }

  // One live down payment per project — the partial unique index backstops
  // this check against races; voiding the invoice frees the slot.
  const { data: existingDownPayment } = await supabase
    .from('invoices')
    .select('id')
    .eq('project_id', projectId)
    .eq('kind', 'downpayment')
    .neq('status', 'void')
    .maybeSingle()
  if (existingDownPayment) {
    return { error: 'A down payment invoice already exists for this project — void it first to request another.' }
  }

  // Base = the project's fixed price. Hourly projects have no total to take a
  // percentage of; a linked flat-rate rate card entry is the fallback (same
  // raw number the project form would have written into fixed_rate).
  let base = project.fixed_rate != null ? Number(project.fixed_rate) : null
  if ((base == null || base <= 0) && project.service_rate_id) {
    const { data: rate } = await supabase
      .from('service_rates')
      .select('unit, unit_rate')
      .eq('id', project.service_rate_id)
      .maybeSingle()
    if (rate && rate.unit !== 'hour') base = Number(rate.unit_rate)
  }
  if (base == null || !(base > 0)) {
    return {
      error: 'Set a fixed amount on this project (or link a flat-rate package) before requesting a down payment.',
    }
  }

  const amount = round2((base * percent) / 100)
  if (amount <= 0) return { error: 'That down payment rounds to zero — check the project rate.' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('taxes, automation_prefs')
    .eq('id', userId)
    .maybeSingle()
  const taxes = coerceTaxes(profile?.taxes)
  const dueDays = parseAutomationPrefs(profile?.automation_prefs).invoiceDueDays
  const issueDate = manilaToday()
  const dueDate = new Date(Date.parse(`${issueDate}T00:00:00Z`) + dueDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)

  const claim = await claimFormSubmission(supabase, userId, submissionKey)
  if (claim.kind === 'in_progress') {
    return { error: 'That invoice is still being saved — give it a moment, then reload.' }
  }
  if (claim.kind === 'replay') {
    const replayed = claim.response as { invoiceId?: string }
    if (replayed?.invoiceId) {
      revalidatePath('/invoices')
      redirect(`/invoices/${replayed.invoiceId}`)
    }
    return { error: 'That invoice was already created — reload the page to see it.' }
  }

  const draft = await insertInvoiceDraft(supabase, {
    userId,
    clientId: client.id,
    projectId,
    issueDate,
    dueDate,
    notes: `Down payment (${percent}%) requested for "${project.name}".`,
    taxes,
    items: [
      {
        description: `Down payment (${percent}%) — ${project.name}`,
        quantity: 1,
        unit_rate: amount,
      },
    ],
    kind: 'downpayment',
  })

  if (!draft.ok) {
    await releaseFormClaim(supabase, userId, submissionKey)
    return { error: draft.error }
  }

  await storeFormResponse(supabase, userId, submissionKey, { invoiceId: draft.id })

  revalidatePath('/invoices')
  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/dashboard')
  redirect(`/invoices/${draft.id}`)
}
