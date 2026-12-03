'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { parseRecurringLines } from '@/lib/automations/recurring'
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

  const { data: client } = await supabase.from('clients').select('id').eq('id', fields.clientId).maybeSingle()
  if (!client) return { error: 'That client could not be found.' }

  const { error } = await supabase.from('recurring_invoices').insert({
    user_id: userId,
    client_id: fields.clientId,
    project_id: fields.projectId,
    label: fields.label,
    cadence: fields.cadence,
    lines,
    next_run_on: fields.nextRunOn,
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

  const { data: client } = await supabase.from('clients').select('id').eq('id', fields.clientId).maybeSingle()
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
