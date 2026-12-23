'use server'

import { randomUUID } from 'node:crypto'
import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { nowDateInput } from '@/lib/format'
import { callIcs, fetchCallSnapshot, isCallStatus, manilaToIso } from '@/lib/call'
import { scheduleCall, updateCallRecord } from '@/lib/api-mutations'
import { renderCallEmail } from '@/lib/call-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { siteUrl } from '@/lib/site'
import { isEmail, isUuid, optionalText, text, type FormState } from '@/lib/validation'
import { createNotification } from '@/lib/notifications'
import { manilaDate } from '@/lib/due'
import { taskReminderInputs } from '@/lib/task-reminders'
import { noteHtmlFromText, sanitizeNoteHtml } from '@/lib/note-html'
import { summarizeStandups as generateStandupSummary } from '@/lib/ai/standup-summary'
import { summarizeNoteText } from '@/lib/ai/note-summary'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/

export async function createTodo(_prev: FormState, formData: FormData): Promise<FormState> {
  const title = text(formData, 'title')
  const projectId = optionalText(formData, 'project_id')
  const dueDate = text(formData, 'due_date') || nowDateInput()

  if (!title) return { error: 'To-do title is required.' }
  if (title.length > 200) return { error: 'Keep the title under 200 characters.' }
  if (!DATE_RE.test(dueDate)) return { error: 'Pick a valid date for this to-do.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  if (projectId) {
    const { data: project } = await supabase.from('projects').select('id').eq('id', projectId).is('deleted_at', null).maybeSingle()
    if (!project) return { error: 'That project could not be found.' }
  }

  const { error } = await supabase.from('todos').insert({
    user_id: data.claims.sub,
    project_id: projectId ?? null,
    title,
    due_date: dueDate,
  })
  if (error) {
    logError('create todo failed', { error })
    return { error: 'Could not save the to-do — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'Added to your list.' }
}

export async function toggleTodo(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That to-do could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { data: current } = await supabase
    .from('todos')
    .select('completed_at')
    .eq('id', id)
    .eq('user_id', data.claims.sub)
    .maybeSingle()
  if (!current) return { error: 'That to-do could not be found.' }

  const { error } = await supabase
    .from('todos')
    .update({ completed_at: current.completed_at ? null : new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('toggle todo failed', { error })
    return { error: 'Could not update the to-do — please try again.' }
  }

  revalidatePath('/focus')
  return {}
}

// Focus fills the bell for anything already overdue and anything due by
// tomorrow. The shared builder dedupes per task, due date, and state, so
// repeated page loads are safe and the daily cron can write the same rows.
export async function remindDueSoon(): Promise<void> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return

  const now = new Date()
  const tomorrow = manilaDate(new Date(now.getTime() + 86_400_000))
  const { data: rows, error } = await supabase
    .from('tasks')
    .select('id, title, status, due_date, due_time, project_id, project:projects(name)')
    .lte('due_date', tomorrow)
    .neq('status', 'done')
  if (error) {
    logError('task reminders lookup failed', { error })
    return
  }

  const mapped = ((rows ?? []) as {
    id: string
    title: string
    status: string | null
    due_date: string | null
    due_time: string | null
    project_id: string | null
    project: { name: string | null } | { name: string | null }[] | null
  }[]).map((row) => {
    const project = Array.isArray(row.project) ? row.project[0] : row.project
    return { ...row, project_name: project?.name ?? null }
  })

  let inserted = false
  for (const input of taskReminderInputs({ userId, rows: mapped, now })) {
    const result = await createNotification(supabase, input)
    if (!result.ok) logError('task reminder failed', { kind: input.kind, error: result.error })
    else if (result.inserted) inserted = true
  }

  // Refresh the header bell now that the rows exist; the client component
  // stays mounted, so this cannot loop back into the effect.
  if (inserted) revalidatePath('/', 'layout')
}

export async function addToToday(_prev: FormState, formData: FormData): Promise<FormState> {
  const title = text(formData, 'title')
  const projectId = optionalText(formData, 'project_id')
  const dueDate = text(formData, 'due_date') || nowDateInput()

  if (!title) return { error: 'Nothing to add.' }
  if (title.length > 200) return { error: 'Keep the title under 200 characters.' }
  if (!DATE_RE.test(dueDate)) return { error: 'Pick a valid date for this to-do.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('todos').insert({
    user_id: data.claims.sub,
    project_id: projectId ?? null,
    title,
    due_date: dueDate,
  })
  if (error) {
    logError('add deliverable to today failed', { error })
    return { error: 'Could not add the to-do — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'Added to today.' }
}

export async function addDeliverablesToDate(_prev: FormState, formData: FormData): Promise<FormState> {
  const dueDate = text(formData, 'due_date') || nowDateInput()
  if (!DATE_RE.test(dueDate)) return { error: 'Pick a valid date.' }

  let parsed: unknown
  try {
    parsed = JSON.parse(text(formData, 'items') || '[]')
  } catch {
    return { error: 'Could not read selected deliverables.' }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { error: 'Select at least one deliverable.' }
  }
  if (parsed.length > 50) {
    return { error: 'Add up to 50 deliverables at a time.' }
  }

  const items: { title: string; projectId: string | null }[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue
    const rawTitle = String((entry as { title?: unknown }).title ?? '').trim()
    const rawProjectId = (entry as { projectId?: unknown }).projectId
    const projectId = typeof rawProjectId === 'string' && rawProjectId ? rawProjectId : null
    if (!rawTitle || rawTitle.length > 200) continue
    if (projectId && !isUuid(projectId)) return { error: 'Invalid project reference.' }
    items.push({ title: rawTitle, projectId })
  }

  if (items.length === 0) return { error: 'Select at least one deliverable.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('todos').insert(
    items.map((item) => ({
      user_id: data.claims.sub,
      project_id: item.projectId,
      title: item.title,
      due_date: dueDate,
    })),
  )
  if (error) {
    logError('batch add deliverables failed', { error })
    return { error: 'Could not add deliverables — please try again.' }
  }

  revalidatePath('/focus')
  return {
    ok: items.length === 1 ? 'Added 1 deliverable.' : `Added ${items.length} deliverables.`,
  }
}

export async function deleteTodo(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That to-do could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('todos').delete().eq('id', id).eq('user_id', data.claims.sub)
  if (error) {
    logError('delete todo failed', { error })
    return { error: 'Could not delete the to-do — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'To-do removed.' }
}

// --- Notes -------------------------------------------------------------------

async function noteLinks(
  supabase: Awaited<ReturnType<typeof createClient>>,
  projectId: string | null,
  clientId: string | null,
  folderId: string | null,
): Promise<{ error?: string }> {
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }
  if (clientId && !isUuid(clientId)) return { error: 'That client could not be found.' }
  if (folderId && !isUuid(folderId)) return { error: 'That folder could not be found.' }
  if (projectId) {
    const { data } = await supabase.from('projects').select('id').eq('id', projectId).is('deleted_at', null).maybeSingle()
    if (!data) return { error: 'That project could not be found.' }
  }
  if (clientId) {
    const { data } = await supabase.from('clients').select('id').eq('id', clientId).is('deleted_at', null).maybeSingle()
    if (!data) return { error: 'That client could not be found.' }
  }
  if (folderId) {
    const { data } = await supabase.from('note_folders').select('id').eq('id', folderId).maybeSingle()
    if (!data) return { error: 'That folder could not be found.' }
  }
  return {}
}

function noteFields(formData: FormData) {
  const title = optionalText(formData, 'title')
  const body = text(formData, 'body')
  // The rich editor sends body_html; plain forms (quick note, card edit) do
  // not, so their text becomes the HTML and the note flattens cleanly.
  const bodyHtml = formData.has('body_html')
    ? sanitizeNoteHtml(String(formData.get('body_html') ?? ''))
    : noteHtmlFromText(body)
  const day = optionalText(formData, 'day')
  const projectId = optionalText(formData, 'project_id')
  const clientId = optionalText(formData, 'client_id')
  const folderId = optionalText(formData, 'folder_id')
  return { title, body, bodyHtml, day, projectId, clientId, folderId }
}

export async function updateNote(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const { title, body, bodyHtml, projectId, clientId, folderId } = noteFields(formData)
  if (!isUuid(id)) return { error: 'That note could not be found.' }
  if (!body) return { error: 'Write something first.' }
  if (body.length > 10000) return { error: 'Keep the note under 10,000 characters.' }
  if (bodyHtml.length > 20000) return { error: 'Keep the note under 20,000 characters.' }
  if (title && title.length > 200) return { error: 'Keep the title under 200 characters.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const links = await noteLinks(supabase, projectId, clientId, folderId)
  if (links.error) return { error: links.error }

  const { error } = await supabase
    .from('notes')
    .update({
      title: title ?? null,
      body,
      body_html: bodyHtml || null,
      project_id: projectId ?? null,
      client_id: clientId ?? null,
      // The Focus quick-edit form has no folder picker; leave folders alone
      // there instead of clearing them on every edit.
      ...(formData.has('folder_id') ? { folder_id: folderId ?? null } : {}),
    })
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('update note failed', { error })
    return { error: 'Could not save the note — please try again.' }
  }

  revalidatePath('/focus')
  revalidatePath('/focus/notes')
  return { ok: 'Note updated.' }
}

export type NoteSaveState = FormState & { noteId?: string; day?: string }

// Single save path for the Notes editor: inserts when `id` is absent, updates
// when present, and always returns the note id so the client can keep autosaving
// the same note without a round-trip to figure out which row it became.
export async function saveNote(_prev: NoteSaveState, formData: FormData): Promise<NoteSaveState> {
  const id = optionalText(formData, 'id')
  const { title, body, bodyHtml, day, projectId, clientId, folderId } = noteFields(formData)

  if (id && !isUuid(id)) return { error: 'That note could not be found.' }
  if (!body) return { error: 'Write something first.' }
  if (body.length > 10000) return { error: 'Keep the note under 10,000 characters.' }
  if (bodyHtml.length > 20000) return { error: 'Keep the note under 20,000 characters.' }
  if (title && title.length > 200) return { error: 'Keep the title under 200 characters.' }
  if (day && !DATE_RE.test(day)) return { error: 'Pick a valid date.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const links = await noteLinks(supabase, projectId, clientId, folderId)
  if (links.error) return { error: links.error }

  const fields = {
    title: title ?? null,
    body,
    body_html: bodyHtml || null,
    project_id: projectId ?? null,
    client_id: clientId ?? null,
    folder_id: folderId ?? null,
  }

  if (id) {
    // `day` is the note's creation date — stamped once at insert and never
    // moved by later saves (the editor has no date picker).
    const { error } = await supabase
      .from('notes')
      .update(fields)
      .eq('id', id)
      .eq('user_id', data.claims.sub)
    if (error) {
      logError('save note failed', { error })
      return { error: 'Could not save the note — please try again.' }
    }
    // No revalidatePath: this runs on every autosave, and refetching the whole
    // Focus route would make each save flash the page. The gallery merges the
    // result into its own list instead.
    return { ok: 'Note saved.', noteId: id }
  }

  const storedDay = day ?? manilaDate(new Date())
  const { data: inserted, error } = await supabase
    .from('notes')
    .insert({ user_id: data.claims.sub, ...fields, day: storedDay })
    .select('id')
    .single()
  if (error) {
    logError('save note failed', { error })
    return { error: 'Could not save the note — please try again.' }
  }
  return { ok: 'Note saved.', noteId: inserted.id, day: storedDay }
}

export async function deleteNote(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That note could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('notes').delete().eq('id', id).eq('user_id', data.claims.sub)
  if (error) {
    logError('delete note failed', { error })
    return { error: 'Could not delete the note — please try again.' }
  }

  revalidatePath('/focus')
  revalidatePath('/focus/notes')
  return { ok: 'Note deleted.' }
}

// Folders are a light user-named grouping; deleting one keeps its notes and
// just clears their folder link (FK is `on delete set null`).
export async function createNoteFolder(_prev: FormState, formData: FormData): Promise<FormState> {
  const name = text(formData, 'name')
  if (!name) return { error: 'Name the folder first.' }
  if (name.length > 60) return { error: 'Keep the folder name under 60 characters.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('note_folders')
    .insert({ user_id: data.claims.sub, name })
  if (error) {
    logError('create note folder failed', { error })
    return { error: 'Could not add the folder — please try again.' }
  }

  revalidatePath('/focus/notes')
  return { ok: 'Folder added.' }
}

export async function deleteNoteFolder(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That folder could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('note_folders')
    .delete()
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('delete note folder failed', { error })
    return { error: 'Could not delete the folder — please try again.' }
  }

  revalidatePath('/focus/notes')
  return { ok: 'Folder deleted.' }
}

// --- Stand-ups ----------------------------------------------------------------

export type StandupSaveState = FormState & { standupId?: string }

export async function saveStandup(_prev: StandupSaveState, formData: FormData): Promise<StandupSaveState> {
  const day = text(formData, 'day')
  const yesterday = optionalText(formData, 'yesterday')
  const todayPlan = optionalText(formData, 'today_plan')
  const blockers = optionalText(formData, 'blockers')

  if (!DATE_RE.test(day)) return { error: 'Pick a valid date.' }
  for (const [label, value] of [
    ['Yesterday', yesterday],
    ["Today's plan", todayPlan],
    ['Blockers', blockers],
  ] as const) {
    if (value && value.length > 4000) return { error: `Keep ${label} under 4,000 characters.` }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { data: saved, error } = await supabase
    .from('standups')
    .upsert(
      {
        user_id: data.claims.sub,
        day,
        yesterday: yesterday ?? null,
        today_plan: todayPlan ?? null,
        blockers: blockers ?? null,
      },
      { onConflict: 'user_id,day' },
    )
    .select('id')
    .single()
  if (error) {
    logError('save standup failed', { error })
    return { error: 'Could not save the stand-up — please try again.' }
  }

  // Silent like note autosaves: the panel merges the result locally, so
  // refetching the whole Focus route on every keystroke-save would only flash.
  return { ok: 'Stand-up saved.', standupId: saved.id }
}

export async function deleteStandup(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That stand-up could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('standups').delete().eq('id', id).eq('user_id', data.claims.sub)
  if (error) {
    logError('delete standup failed', { error })
    return { error: 'Could not delete the stand-up — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'Stand-up deleted.' }
}

export type StandupSummaryState = FormState & { summary?: string }

export async function summarizeStandups(
  _prev: StandupSummaryState,
  formData: FormData,
): Promise<StandupSummaryState> {
  const days = Number(text(formData, 'days'))
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const result = await generateStandupSummary(supabase, data.claims.sub, days)
  if (!result.ok) return { error: result.error }
  return { ok: 'Summary ready.', summary: result.summary }
}

export type NoteSummaryState = FormState & { summary?: string }

export async function summarizeNote(
  _prev: NoteSummaryState,
  formData: FormData,
): Promise<NoteSummaryState> {
  const title = optionalText(formData, 'title') ?? ''
  const body = text(formData, 'body')

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const result = await summarizeNoteText(supabase, data.claims.sub, title, body)
  if (!result.ok) return { error: result.error }
  return { ok: 'Summary ready.', summary: result.summary }
}

// --- Calls -------------------------------------------------------------------

export async function createCall(_prev: FormState, formData: FormData): Promise<FormState> {
  const date = text(formData, 'call_date')
  const time = text(formData, 'call_time')

  if (!TIME_RE.test(time)) return { error: 'Pick a start time.' }

  const scheduledAt = manilaToIso(date, time)
  if (!scheduledAt) return { error: 'Pick a valid date and time.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // Shared with the integration API, so the form and the API cannot drift.
  const result = await scheduleCall(supabase, userId, {
    title: text(formData, 'title'),
    client_id: optionalText(formData, 'client_id'),
    scheduled_at: scheduledAt,
    duration_minutes: text(formData, 'duration_minutes'),
    location: optionalText(formData, 'location'),
    notes: optionalText(formData, 'notes'),
  })
  if (!result.ok) return { error: result.error }

  revalidatePath('/focus')
  return { ok: 'Call scheduled.' }
}

export async function updateCall(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const date = text(formData, 'call_date')
  const time = text(formData, 'call_time')

  if (!isUuid(id)) return { error: 'That call could not be found.' }
  if (!TIME_RE.test(time)) return { error: 'Pick a start time.' }

  const scheduledAt = manilaToIso(date, time)
  if (!scheduledAt) return { error: 'Pick a valid date and time.' }

  const duration = Number(text(formData, 'duration_minutes'))
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
    return { error: 'Pick a duration between 1 minute and 24 hours.' }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const result = await updateCallRecord(supabase, userId, id, {
    title: text(formData, 'title'),
    client_id: optionalText(formData, 'client_id') ?? null,
    scheduled_at: scheduledAt,
    duration_minutes: duration,
    location: optionalText(formData, 'location') ?? null,
    notes: optionalText(formData, 'notes') ?? null,
  })
  if (!result.ok) return { error: result.error }

  revalidatePath('/focus')
  return { ok: 'Call updated.' }
}

export async function deleteCall(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That call could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('calls').delete().eq('id', id).eq('user_id', data.claims.sub)
  if (error) {
    logError('delete call failed', { error })
    return { error: 'Could not delete the call — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'Call removed.' }
}

// Rotating public_token kills every previously sent invite link — use it when
// a link may have leaked. The client needs a fresh invite email for the new
// /c/ URL.
export async function rotateCallLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That call could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('calls')
    .update({ public_token: randomUUID() })
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) {
    logError('rotate call link failed', { error })
    return { error: 'Could not rotate the link — please try again.' }
  }

  revalidatePath('/focus')
  return { ok: 'Link rotated — send a new invite so the client gets the fresh URL.' }
}

export async function setCallStatus(id: string, status: string): Promise<void> {
  if (!isUuid(id) || !isCallStatus(status)) return

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return

  const { error } = await supabase
    .from('calls')
    .update({ status })
    .eq('id', id)
    .eq('user_id', data.claims.sub)
  if (error) logError('set call status failed', { error })

  revalidatePath('/focus')
}

export async function sendCallInvite(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That call could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  if (!emailConfigured()) {
    return { error: 'Email is not set up yet — add RESEND_API_KEY and EMAIL_FROM to enable sending.' }
  }

  const call = await fetchCallSnapshot(supabase, id, userId)
  if (!call) return { error: 'That call could not be found.' }

  const to = call.client?.email?.trim()
  if (!to || !isEmail(to)) {
    return { error: 'Add a valid email address to this client before sending.' }
  }

  const base = await siteUrl()
  const link = base ? `${base}/c/${call.publicToken}` : null

  const { subject, html, text: body } = renderCallEmail(call, link, true)
  const ics = await callIcs(call, link)
  const result = await sendEmail({
    to,
    subject,
    html,
    text: body,
    replyTo: call.business.email ?? undefined,
    attachments: [{ filename: 'call.ics', content: Buffer.from(ics, 'utf8').toString('base64') }],
  })
  if (!result.ok) return { error: result.error }

  const { error: updateError } = await supabase
    .from('calls')
    .update({ invited_at: new Date().toISOString(), invited_to: to })
    .eq('id', id)
  if (updateError) logError('record call invite failed', { error: updateError })

  revalidatePath('/focus')
  return { ok: `Invite emailed to ${to}.` }
}