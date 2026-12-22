'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { manilaToday } from '@/lib/format'
import { normalizeCurrency } from '@/lib/currency'
import { parseRecurringLines } from '@/lib/recurring-lines'
import { recurringTemplateItems } from '@/lib/automations/recurring'
import { profileTaxes } from '@/lib/automations/shared'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { insertInvoiceDraft, type DraftInvoiceLine } from '@/lib/invoice-draft'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { isUuid, optionalText, text, type FormState } from '@/lib/validation'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CADENCES = new Set(['weekly', 'monthly'])

function readTemplateFields(formData: FormData) {
  return {
    id: text(formData, 'id'),
    label: text(formData, 'label'),
    clientId: text(formData, 'client_id'),
    projectId: optionalText(formData, 'project_id'),
    cadence: text(formData, 'cadence'),
    nextRunOn: text(formData, 'next_run_on'),
    linesRaw: text(formData, 'lines'),
    autoSend: formData.get('auto_send') === 'on',
  }
}

function validateTemplate(formData: FormData) {
  const fields = readTemplateFields(formData)
  if (!fields.label) return { error: 'Give this template a name, e.g. "Monthly retainer".' }
  if (fields.label.length > 120) return { error: 'Keep the name under 120 characters.' }
  if (!isUuid(fields.clientId)) return { error: 'Choose a client.' }
  if (fields.projectId && !isUuid(fields.projectId)) return { error: 'That project could not be found.' }
  if (!CADENCES.has(fields.cadence)) return { error: 'Choose weekly or monthly.' }
  if (!DATE_RE.test(fields.nextRunOn)) return { error: 'Pick a valid first run date.' }

  let parsed: unknown
  try {
    parsed = JSON.parse(fields.linesRaw || '[]')
  } catch {
    return { error: 'The invoice lines could not be read — please rebuild them.' }
  }
  const lines = parseRecurringLines(parsed)
  if (!lines) return { error: 'Add at least one line with a description, quantity and rate.' }

  return { fields, lines }
}

export async function createRecurringInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = validateTemplate(formData)
  if ('error' in result) return { error: result.error }
  const { fields, lines } = result

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: client } = await supabase.from('clients').select('id').eq('id', fields.clientId).is('deleted_at', null).maybeSingle()
  if (!client) return { error: 'That client could not be found.' }

  const { error } = await supabase.from('recurring_invoices').insert({
    user_id: userId,
    client_id: fields.clientId,
    project_id: fields.projectId,
    label: fields.label,
    cadence: fields.cadence,
    lines,
    next_run_on: fields.nextRunOn,
    auto_send: fields.autoSend,
  })
  if (error) {
    logError('create recurring invoice failed', { error })
    return { error: 'Could not save the template — please try again.' }
  }

  revalidatePath('/invoices/recurring')
  return { ok: 'Recurring invoice template saved.' }
}

export async function updateRecurringInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = validateTemplate(formData)
  if ('error' in result) return { error: result.error }
  const { fields, lines } = result
  if (!isUuid(fields.id)) return { error: 'That template could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: client } = await supabase.from('clients').select('id').eq('id', fields.clientId).is('deleted_at', null).maybeSingle()
  if (!client) return { error: 'That client could not be found.' }

  const { error } = await supabase
    .from('recurring_invoices')
    .update({
      client_id: fields.clientId,
      project_id: fields.projectId,
      label: fields.label,
      cadence: fields.cadence,
      lines,
      next_run_on: fields.nextRunOn,
      auto_send: fields.autoSend,
    })
    .eq('id', fields.id)
    .eq('user_id', userId)
  if (error) {
    logError('update recurring invoice failed', { error })
    return { error: 'Could not save the template — please try again.' }
  }

  revalidatePath('/invoices/recurring')
  return { ok: 'Recurring invoice template saved.' }
}

export async function setRecurringStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const status = text(formData, 'status')
  if (!isUuid(id)) return { error: 'That template could not be found.' }
  if (status !== 'active' && status !== 'paused') return { error: 'Unknown status.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('recurring_invoices')
    .update({ status })
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('set recurring status failed', { error })
    return { error: 'Could not update the template — please try again.' }
  }

  revalidatePath('/invoices/recurring')
  return { ok: status === 'active' ? 'Template resumed.' : 'Template paused.' }
}

export async function deleteRecurringInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That template could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('recurring_invoices')
    .delete()
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('delete recurring invoice failed', { error })
    return { error: 'Could not delete the template — please try again.' }
  }

  revalidatePath('/invoices/recurring')
  return { ok: 'Template deleted. Invoices it already drafted are untouched.' }
}

// --- "Make recurring" shortcuts -------------------------------------------------
// Both seed a template from records the user already created, so retainer-style
// billing never means re-typing the same lines. Defaults: monthly, first run
// tomorrow, auto-send off — everything stays editable on the recurring page.

function tomorrowIso(): string {
  return new Date(Date.parse(`${manilaToday()}T00:00:00Z`) + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
}

async function insertSeededTemplate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  input: { clientId: string; projectId: string | null; label: string; lines: unknown },
): Promise<FormState> {
  const lines = parseRecurringLines(input.lines)
  if (!lines) return { error: 'That record has no billable lines to recur.' }

  const { error } = await supabase.from('recurring_invoices').insert({
    user_id: userId,
    client_id: input.clientId,
    project_id: input.projectId,
    label: input.label.slice(0, 120),
    cadence: 'monthly',
    lines,
    next_run_on: tomorrowIso(),
    auto_send: false,
  })
  if (error) {
    logError('create recurring from record failed', { error })
    return { error: 'Could not create the template — please try again.' }
  }

  revalidatePath('/invoices/recurring')
  redirect('/invoices/recurring')
}

export async function createRecurringFromInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: invoice } = await supabase
    .from('invoices')
    .select('number, status, client_id, project_id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (!invoice) return { error: 'That invoice could not be found.' }
  if (invoice.status === 'void') return { error: 'Voided invoices cannot become recurring.' }

  const { data: items } = await supabase
    .from('invoice_items')
    .select('description, quantity, unit_rate')
    .eq('invoice_id', id)
    .order('created_at', { ascending: true })

  return insertSeededTemplate(supabase, userId, {
    clientId: invoice.client_id as string,
    projectId: (invoice.project_id as string | null) ?? null,
    label: `Recurring — ${invoice.number as string}`,
    lines: items ?? [],
  })
}

// "Run now" — draft the next invoice immediately without touching the
// schedule. Same line resolution as the cron job (rate card prices, FX), and
// the same-day period key means double-clicks can't duplicate the draft.
export async function runRecurringNow(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That template could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: template } = await supabase
    .from('recurring_invoices')
    .select('id, client_id, project_id, label, lines')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (!template) return { error: 'That template could not be found.' }

  const lines = parseRecurringLines(template.lines)
  if (!lines) return { error: 'That template has no valid lines — edit it first.' }

  const { data: client } = await supabase
    .from('clients')
    .select('currency')
    .eq('id', template.client_id as string)
    .maybeSingle()

  let items: DraftInvoiceLine[]
  try {
    items = await recurringTemplateItems(supabase, lines, normalizeCurrency(client?.currency))
  } catch (error) {
    logError('run recurring now failed', { error })
    return { error: 'Could not price the template lines — please try again.' }
  }
  if (items.length === 0) return { error: 'That template produced no invoice lines.' }

  const prefs = await loadAutomationPrefs(supabase, [userId])
  const dueDays = prefs.get(userId)?.invoiceDueDays ?? 14
  const today = manilaToday()
  const due = new Date(Date.parse(`${today}T00:00:00Z`) + dueDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)

  const draft = await insertInvoiceDraft(supabase, {
    userId,
    clientId: template.client_id as string,
    projectId: (template.project_id as string | null) ?? null,
    issueDate: today,
    dueDate: due,
    notes: `Recurring — ${template.label as string}. Run manually.`,
    taxes: await profileTaxes(supabase, userId),
    items,
    automationPeriod: `manual:${id}:${today}`,
  })
  if (!draft.ok) return { error: draft.error }

  revalidatePath('/invoices/recurring')
  revalidatePath('/invoices')
  if (draft.duplicate) return { ok: `Already drafted today (${draft.number}).` }
  return { ok: `Draft ${draft.number} created — review it under Invoices.` }
}

export async function createRecurringFromQuotation(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const quote = await fetchQuotationSnapshot(supabase, id, userId)
  if (!quote) return { error: 'That quotation could not be found.' }
  if (quote.status !== 'accepted' && quote.status !== 'converted') {
    return { error: 'Only accepted quotations can become recurring.' }
  }
  if (!quote.clientId) return { error: 'This quotation has no client to bill.' }

  // Inclusions fold into the description the same way quotation→invoice does —
  // recurring lines have no inclusions field of their own.
  const lines = quote.items.map((item) => ({
    description: item.inclusions.length
      ? `${item.description} — includes: ${item.inclusions.join(', ')}`
      : item.description,
    quantity: item.quantity,
    unit_rate: item.unit_rate,
  }))

  return insertSeededTemplate(supabase, userId, {
    clientId: quote.clientId,
    projectId: quote.projectId ?? null,
    label: `Recurring — ${quote.number}`,
    lines,
  })
}
