'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient as createSupabaseClient } from '@/lib/supabase/server'
import { attachmentPathsForProjectIds, removeAttachmentObjects } from '@/lib/attachments-server'
import { createClientRecord } from '@/lib/api-mutations'
import { generatePortalCode } from '@/lib/client-portal'
import { isEmail, isUuid, optionalText, text, type FormState } from '@/lib/validation'
import { isCurrency } from '@/lib/currency'
import { planLimitError, resolvePlan } from '@/lib/plans'

function readClient(formData: FormData) {
  return {
    name: text(formData, 'name'),
    company: optionalText(formData, 'company'),
    email: optionalText(formData, 'email'),
    address: optionalText(formData, 'address'),
    tax_id: optionalText(formData, 'tax_id'),
    currency: optionalText(formData, 'currency'),
    notes: optionalText(formData, 'notes'),
  }
}

export async function createClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createSupabaseClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const plan = await resolvePlan(supabase, userId)
  const { count } = await supabase
    .from('clients')
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null)
  const limitError = planLimitError(plan, 'clients', count ?? 0)
  if (limitError) return { error: limitError }

  // Shared with the integration API, so the form and the API cannot drift.
  const result = await createClientRecord(supabase, userId, readClient(formData))
  if (!result.ok) return { error: result.error }

  revalidatePath('/clients')
  redirect(`/clients/${result.value.id}`)
}

export async function updateClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const values = readClient(formData)

  if (!isUuid(id)) return { error: 'That client could not be found.' }
  if (!values.name) return { error: 'Client name is required.' }
  if (values.email && !isEmail(values.email)) {
    return { error: 'Enter a valid email address, or leave it blank.' }
  }
  if (values.currency && !isCurrency(values.currency)) {
    return { error: 'Choose a valid currency.' }
  }

  const supabase = await createSupabaseClient()
  const { currency, ...rest } = values
  const { error } = await supabase
    .from('clients')
    .update({ ...rest, ...(currency ? { currency: currency.toUpperCase() } : {}) })
    .eq('id', id)

  if (error) {
    logError('update client failed', { error })
    return { error: 'Could not save the client — please try again.' }
  }

  revalidatePath('/clients')
  revalidatePath(`/clients/${id}`)
  redirect(`/clients/${id}`)
}

// Archive is the gentle alternative to delete: the client leaves every list
// and picker, while everything they own stays exactly as it is. The update is
// RLS-scoped to the owner, and `.select()` proves the row landed — and was
// visible to this session — before we claim success.
async function setArchived(id: string, archived: boolean): Promise<FormState> {
  const supabase = await createSupabaseClient()
  const { data, error } = await supabase
    .from('clients')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError(`${archived ? 'archive' : 'restore'} client failed`, { error })
    return { error: 'Could not update that client — please try again.' }
  }
  if (!data) return { error: 'That client could not be found.' }

  revalidatePath('/clients')
  revalidatePath(`/clients/${id}`)
  return { ok: archived ? 'Client archived.' : 'Client restored.' }
}

export async function archiveClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }
  return setArchived(id, true)
}

export async function restoreClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }
  return setArchived(id, false)
}

// Portal codes are retried on a unique-index collision rather than checked
// up front — at this entropy a collision is astronomically unlikely, so this
// only ever runs once in practice.
async function setPortalCode(id: string, enabled: boolean): Promise<FormState> {
  const supabase = await createSupabaseClient()

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabase
      .from('clients')
      .update({ portal_code: enabled ? generatePortalCode() : null, portal_enabled: enabled })
      .eq('id', id)
      .select('id')
      .maybeSingle()

    if (!error) {
      if (!data) return { error: 'That client could not be found.' }
      revalidatePath(`/clients/${id}`)
      return { ok: enabled ? 'Client portal enabled.' : 'Client portal disabled.' }
    }
    if (error.code !== '23505') {
      logError('set client portal code failed', { error })
      return { error: 'Could not update the client portal — please try again.' }
    }
    // Unique violation on a freshly generated code: try again with a new one.
  }

  return { error: 'Could not update the client portal — please try again.' }
}

export async function enableClientPortal(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }
  return setPortalCode(id, true)
}

export async function regeneratePortalCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }
  return setPortalCode(id, true)
}

export async function disableClientPortal(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }
  return setPortalCode(id, false)
}

export async function deleteClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }

  const supabase = await createSupabaseClient()
  const { count } = await supabase
    .from('invoices')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', id)
  if ((count ?? 0) > 0) {
    return { error: 'This client has invoices. Void or delete those first.' }
  }

  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('clients')
    .update({ deleted_at: now })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('delete client failed', { error })
    return { error: 'Could not delete the client — please try again.' }
  }
  if (!data) return { error: 'That client could not be found.' }

  // Soft-delete the client's projects too so they disappear with it and
  // restore together. Same timestamp lets restore distinguish these from
  // projects deleted individually before the client. Storage/rows purge later.
  const { error: projectError } = await supabase
    .from('projects')
    .update({ deleted_at: now })
    .eq('client_id', id)
    .is('deleted_at', null)
  if (projectError) logError('soft-delete client projects failed', { error: projectError, clientId: id })

  revalidatePath('/clients')
  revalidatePath('/projects')
  redirect('/clients')
}

export async function restoreDeletedClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That client could not be found.' }

  const supabase = await createSupabaseClient()
  const { data: row } = await supabase
    .from('clients')
    .select('id, deleted_at')
    .eq('id', id)
    .maybeSingle()
  if (!row) return { error: 'That client could not be found.' }

  if (row.deleted_at) {
    const { error } = await supabase
      .from('clients')
      .update({ deleted_at: null })
      .eq('id', id)
      .eq('deleted_at', row.deleted_at)
    if (error) {
      logError('restore client failed', { error })
      return { error: 'Could not restore the client — please try again.' }
    }
    // Restore projects deleted together with the client (same timestamp).
    // Projects deleted individually before the client keep their own stamp.
    await supabase
      .from('projects')
      .update({ deleted_at: null })
      .eq('client_id', id)
      .eq('deleted_at', row.deleted_at)
  }

  revalidatePath('/clients')
  revalidatePath(`/clients/${id}`)
  revalidatePath('/projects')
  return { ok: 'Client restored.' }
}

// datetime-local submits "YYYY-MM-DDTHH:MM" with no zone. The app runs on
// Manila time everywhere else, so the picked wall time is read as UTC+8.
function parseEndsAt(raw: string): { value: string | null } | { error: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw)
  if (!match) return { error: 'Pick a valid end date and time.' }
  const [, y, mo, d, h, mi] = match.map(Number)
  const ms = Date.UTC(y, mo - 1, d, h, mi) - 8 * 3600 * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return { error: 'Pick a valid end date and time.' }
  return { value: date.toISOString() }
}

// Broadcasts a title + body to the client portal. "All" resolves to every
// active client server-side; "selected" re-reads the ids through RLS so only
// this user's own active clients can be stored.
export async function publishAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
  const title = text(formData, 'title')
  const body = text(formData, 'body')
  const audience = text(formData, 'audience')
  const endsRaw = optionalText(formData, 'ends_at')

  if (!title) return { error: 'Give the announcement a title.' }
  if (title.length > 200) return { error: 'Keep the title under 200 characters.' }
  if (!body) return { error: 'Write the announcement message.' }
  if (body.length > 5000) return { error: 'Keep the message under 5,000 characters.' }

  const supabase = await createSupabaseClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  let clientIds: string[]
  if (audience === 'all') {
    const { data } = await supabase.from('clients').select('id').is('deleted_at', null).is('archived_at', null)
    clientIds = (data ?? []).map((row) => row.id)
  } else {
    const requested = Array.from(new Set(formData.getAll('client_ids').map(String).filter(isUuid)))
    if (requested.length === 0) return { error: 'Choose at least one client.' }
    const { data } = await supabase
      .from('clients')
      .select('id')
      .in('id', requested)
      .is('deleted_at', null)
      .is('archived_at', null)
    clientIds = (data ?? []).map((row) => row.id)
    if (clientIds.length === 0) return { error: 'Those clients could not be found.' }
  }

  if (clientIds.length === 0) {
    return { error: 'You have no active clients to announce to.' }
  }

  let endsAt: string | null = null
  if (endsRaw) {
    const parsed = parseEndsAt(endsRaw)
    if ('error' in parsed) return { error: parsed.error }
    endsAt = parsed.value
  }

  const { error } = await supabase
    .from('announcements')
    .insert({ user_id: userId, title, body, client_ids: clientIds, ends_at: endsAt })

  if (error) {
    logError('publish announcement failed', { error })
    return { error: 'Could not send the announcement — please try again.' }
  }

  revalidatePath('/clients/announcements')
  return { ok: `Announcement sent to ${clientIds.length} client${clientIds.length === 1 ? '' : 's'}.` }
}

// Manual archive/restore. `archived` arrives as a hidden field so one action
// serves both ConfirmAction buttons.
export async function setAnnouncementArchived(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const archived = text(formData, 'archived') === '1'
  if (!isUuid(id)) return { error: 'That announcement could not be found.' }

  const supabase = await createSupabaseClient()
  const { data, error } = await supabase
    .from('announcements')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('archive announcement failed', { error })
    return { error: 'Could not update the announcement — please try again.' }
  }
  if (!data) return { error: 'That announcement could not be found.' }

  revalidatePath('/clients/announcements')
  return { ok: archived ? 'Announcement archived.' : 'Announcement restored.' }
}

export async function deleteAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That announcement could not be found.' }

  const supabase = await createSupabaseClient()
  const { data, error } = await supabase
    .from('announcements')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('delete announcement failed', { error })
    return { error: 'Could not delete the announcement — please try again.' }
  }
  if (!data) return { error: 'That announcement could not be found.' }

  revalidatePath('/clients/announcements')
  return { ok: 'Announcement deleted.' }
}
