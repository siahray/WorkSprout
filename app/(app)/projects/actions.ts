'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { attachmentPathsForParent, removeAttachmentObjects } from '@/lib/attachments-server'
import { normalizeProjectLinkUrl } from '@/lib/project-links'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { claimFormSubmission, releaseFormClaim, storeFormResponse } from '@/lib/form-idempotency'
import { coerceTaxes, round2 } from '@/lib/tax'
import { manilaToday } from '@/lib/format'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { isUuid, money, optionalText, text, type FormState } from '@/lib/validation'
import { parseInclusionsField } from '@/lib/service-rates'

const PROJECT_STATUSES = ['active', 'completed', 'on_hold', 'archived']
const TASK_STATUSES = ['todo', 'in_progress', 'done']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

// HTML date inputs submit YYYY-MM-DD or ''. Anything else is treated as unset.
function dueDate(formData: FormData): string | null {
  const value = optionalText(formData, 'due_date')
  return value && DATE_RE.test(value) ? value : null
}

function readProject(formData: FormData) {
  const hourlyRaw = text(formData, 'hourly_rate')
  const fixedRaw = text(formData, 'fixed_rate')
  const status = text(formData, 'status')

  return {
    name: text(formData, 'name'),
    client_id: text(formData, 'client_id'),
    description: optionalText(formData, 'description'),
    status: PROJECT_STATUSES.includes(status) ? status : 'active',
    hourlyRate: hourlyRaw ? money(formData, 'hourly_rate') : null,
    fixedRate: fixedRaw ? money(formData, 'fixed_rate') : null,
    hourlyRaw,
    fixedRaw,
    serviceRateId: optionalText(formData, 'service_rate_id'),
    revisionsIncludedRaw: text(formData, 'revisions_included'),
    inclusions: parseInclusionsField(text(formData, 'inclusions')),
  }
}

function revisionsIncluded(raw: string): number | null | 'invalid' {
  if (!raw) return null
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > 100) return 'invalid'
  return n
}

function validateRates(values: ReturnType<typeof readProject>): string | null {
  if (values.hourlyRaw && values.hourlyRate === null) return 'Enter a valid hourly rate, or leave it blank.'
  if (values.fixedRaw && values.fixedRate === null) return 'Enter a valid fixed amount, or leave it blank.'
  return null
}

// Both rates are kept side by side: the hourly rate is never wiped when a fixed
// amount is set, so a project can track hourly value and bill a fixed price.
// Rate-card links are validated through an RLS-scoped read so a hand-built
// request can't attach someone else's rate (or a deleted one) to a project.
async function rateCardEntryExists(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
): Promise<boolean> {
  if (!isUuid(id)) return false
  const { data } = await supabase.from('service_rates').select('id').eq('id', id).maybeSingle()
  return Boolean(data)
}

function rateColumns(values: ReturnType<typeof readProject>) {
  return { hourly_rate: values.hourlyRate, fixed_rate: values.fixedRate }
}

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = readProject(formData)

  if (!values.name) return { error: 'Project name is required.' }
  if (!isUuid(values.client_id)) return { error: 'Choose a client for this project.' }
  const rateError = validateRates(values)
  if (rateError) return { error: rateError }
  const revisions = revisionsIncluded(values.revisionsIncludedRaw)
  if (revisions === 'invalid') return { error: 'Enter a whole number of included revisions, or leave it blank.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) return { error: 'Your session expired — sign in again.' }

  // The pickers hide archived clients; re-check here so a stale form or a
  // hand-built request can't start new work under one. The read is RLS-scoped,
  // so a client that isn't the caller's reads as "not found" rather than
  // leaking — and no longer attaches to someone else's client either.
  const { data: clientRow } = await supabase
    .from('clients')
    .select('id, archived_at')
    .eq('id', values.client_id)
    .maybeSingle()
  if (!clientRow) return { error: 'Choose a client for this project.' }
  if (clientRow.archived_at) return { error: 'That client is archived — restore them first.' }

  if (values.serviceRateId && !(await rateCardEntryExists(supabase, values.serviceRateId))) {
    return { error: 'That rate could not be found.' }
  }

  const { data: inserted, error } = await supabase
    .from('projects')
    .insert({
      user_id: data.claims.sub,
      client_id: values.client_id,
      name: values.name,
      description: values.description,
      status: values.status,
      service_rate_id: values.serviceRateId && isUuid(values.serviceRateId) ? values.serviceRateId : null,
      revisions_included: revisions,
      inclusions: values.inclusions,
      ...rateColumns(values),
    })
    .select('id')
    .single()

  if (error || !inserted) {
    logError('create project failed', { error })
    return { error: 'Could not save the project — please try again.' }
  }

  revalidatePath('/projects')
  revalidatePath('/clients')
  redirect(`/projects/${inserted.id}`)
}

export async function updateProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const values = readProject(formData)

  if (!isUuid(id)) return { error: 'That project could not be found.' }
  if (!values.name) return { error: 'Project name is required.' }
  const rateError = validateRates(values)
  if (rateError) return { error: rateError }
  const revisions = revisionsIncluded(values.revisionsIncludedRaw)
  if (revisions === 'invalid') return { error: 'Enter a whole number of included revisions, or leave it blank.' }

  const supabase = await createClient()

  if (values.serviceRateId && !(await rateCardEntryExists(supabase, values.serviceRateId))) {
    return { error: 'That rate could not be found.' }
  }

  const { error } = await supabase
    .from('projects')
    .update({
      name: values.name,
      description: values.description,
      status: values.status,
      service_rate_id:
        values.serviceRateId && isUuid(values.serviceRateId) ? values.serviceRateId : null,
      revisions_included: revisions,
      inclusions: values.inclusions,
      ...rateColumns(values),
    })
    .eq('id', id)

  if (error) {
    logError('update project failed', { error })
    return { error: 'Could not save the project — please try again.' }
  }

  revalidatePath('/projects')
  revalidatePath(`/projects/${id}`)
  redirect(`/projects/${id}`)
}

export async function deleteProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('projects')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('delete project failed', { error })
    return { error: 'Could not delete the project — please try again.' }
  }
  if (!data) return { error: 'That project could not be found.' }

  revalidatePath('/projects')
  revalidatePath('/clients')
  redirect('/projects')
}

export async function restoreDeletedProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data: row } = await supabase
    .from('projects')
    .select('id, client_id, deleted_at')
    .eq('id', id)
    .maybeSingle()
  if (!row) return { error: 'That project could not be found.' }

  // Can't restore a project whose client is still in Recently Deleted.
  if (row.client_id) {
    const { data: client } = await supabase
      .from('clients')
      .select('deleted_at')
      .eq('id', row.client_id)
      .maybeSingle()
    if (client?.deleted_at) {
      return { error: 'Restore this project\'s client first.' }
    }
  }

  if (row.deleted_at) {
    const { error } = await supabase
      .from('projects')
      .update({ deleted_at: null })
      .eq('id', id)
      .eq('deleted_at', row.deleted_at)
    if (error) {
      logError('restore project failed', { error })
      return { error: 'Could not restore the project — please try again.' }
    }
  }

  revalidatePath('/projects')
  revalidatePath(`/projects/${id}`)
  revalidatePath('/clients')
  return { ok: 'Project restored.' }
}



export async function addProjectLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const url = normalizeProjectLinkUrl(text(formData, 'url'))
  const label = optionalText(formData, 'label')?.slice(0, 120) ?? ''

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!url) return { error: 'Enter a valid http(s) link.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('project_links').insert({
    user_id: userId,
    project_id: projectId,
    label,
    url,
  })

  if (error) {
    logError('add project link failed', { error })
    return { error: 'Could not add the link — please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  return { ok: 'Link added — your client can see it in their portal.' }
}

export async function deleteProjectLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')

  if (!isUuid(id)) return { error: 'That link could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('project_links').delete().eq('id', id)

  if (error) {
    logError('delete project link failed', { error })
    return { error: 'Could not remove the link — please try again.' }
  }

  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  return { ok: 'Link removed.' }
}
export async function addPhase(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const title = text(formData, 'title')

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!title) return { error: 'Enter a phase name.' }
  if (title.length > 200) return { error: 'Keep the phase name under 200 characters.' }

  const supabase = await createClient()

  const { data: last } = await supabase
    .from('phases')
    .select('position')
    .eq('project_id', projectId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { error } = await supabase.from('phases').insert({
    project_id: projectId,
    title,
    due_date: dueDate(formData),
    position: (last?.position ?? -1) + 1,
  })

  if (error) {
    logError('add phase failed', { error })
    return { error: 'Could not add the phase. Please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/focus')
  return { ok: 'Phase added.' }
}

export async function deletePhase(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')

  if (!isUuid(id)) return { error: 'That phase could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('phases').delete().eq('id', id)

  if (error) {
    logError('delete phase failed', { error })
    return { error: 'Could not delete the phase. Please try again.' }
  }

  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  revalidatePath('/focus')
  return { ok: 'Phase removed.' }
}

export async function addTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const title = text(formData, 'title')
  const phaseId = optionalText(formData, 'phase_id')

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!title) return { error: 'Enter a task title.' }
  if (phaseId && !isUuid(phaseId)) return { error: 'That phase could not be found.' }

  const supabase = await createClient()

  // Tasks order within their (project, phase) group, so the next position is the
  // highest already in that group plus one. A null phase is its own group.
  let lastQuery = supabase.from('tasks').select('position').eq('project_id', projectId)
  lastQuery = phaseId ? lastQuery.eq('phase_id', phaseId) : lastQuery.is('phase_id', null)
  const { data: last } = await lastQuery
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { error } = await supabase.from('tasks').insert({
    project_id: projectId,
    phase_id: phaseId ?? null,
    title,
    due_date: dueDate(formData),
    position: (last?.position ?? -1) + 1,
  })

  if (error) {
    logError('add task failed', { error })
    return { error: 'Could not add the task — please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/time')
  revalidatePath('/focus')
  return { ok: 'Task added.' }
}

export async function setTaskStatus(id: string, status: string): Promise<void> {
  if (!isUuid(id) || !TASK_STATUSES.includes(status)) return

  const supabase = await createClient()
  const { error } = await supabase.from('tasks').update({ status }).eq('id', id)
  if (error) logError('set task status failed', { error })

  revalidatePath('/projects')
  revalidatePath('/time')
  revalidatePath('/focus')
}

export async function deleteTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That task could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('tasks').delete().eq('id', id)

  if (error) {
    logError('delete task failed', { error })
    return { error: 'Could not delete the task — please try again.' }
  }

  revalidatePath('/projects')
  revalidatePath('/time')
  revalidatePath('/focus')
  return { ok: 'Task deleted.' }
}

export async function addSubtask(_prev: FormState, formData: FormData): Promise<FormState> {
  const parentTaskId = text(formData, 'parent_task_id')
  const projectId = text(formData, 'project_id')
  const title = text(formData, 'title')

  if (!isUuid(parentTaskId) || !isUuid(projectId)) return { error: 'Invalid request.' }
  if (!title) return { error: 'Enter a subtask title.' }

  const supabase = await createClient()

  // Subtasks order within their parent task, so the next position is the highest
  // already under that parent plus one.
  const { data: last } = await supabase
    .from('subtasks')
    .select('position')
    .eq('parent_task_id', parentTaskId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { error } = await supabase.from('subtasks').insert({
    parent_task_id: parentTaskId,
    project_id: projectId,
    title,
    position: (last?.position ?? -1) + 1,
  })

  if (error) {
    logError('add subtask failed', { error })
    return { error: 'Could not add the subtask - please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/focus')
  return { ok: 'Subtask added.' }
}

export async function setSubtaskStatus(id: string, status: string): Promise<void> {
  if (!isUuid(id) || !TASK_STATUSES.includes(status)) return

  const supabase = await createClient()
  const { data } = await supabase.from('subtasks').select('project_id').eq('id', id).maybeSingle()
  const { error } = await supabase.from('subtasks').update({ status }).eq('id', id)
  if (error) logError('set subtask status failed', { error })

  if (data?.project_id) {
    revalidatePath(`/projects/${data.project_id}`)
  }
  revalidatePath('/projects')
  revalidatePath('/focus')
}

export async function deleteSubtask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')

  if (!isUuid(id)) return { error: 'That subtask could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('subtasks').delete().eq('id', id)

  if (error) {
    logError('delete subtask failed', { error })
    return { error: 'Could not delete the subtask - please try again.' }
  }

  if (projectId && isUuid(projectId)) {
    revalidatePath(`/projects/${projectId}`)
  }
  revalidatePath('/projects')
  revalidatePath('/focus')
  return { ok: 'Subtask deleted.' }
}

// Pure: reorder a list of ids by moving `id` one step up or down. Returns the
// same array untouched when the move is a no-op (already at the edge), so the
// caller can bail without writing anything.
function stepOrder(ids: string[], id: string, direction: 'up' | 'down'): string[] {
  const index = ids.indexOf(id)
  const target = direction === 'up' ? index - 1 : index + 1
  if (index === -1 || target < 0 || target >= ids.length) return ids
  const next = [...ids]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

// Rewrites `position` to match the new ordering, but only for rows whose value
// actually moved — so a single-step reorder stays a pair of writes. Returns an
// error message on failure (null on success) so callers report a failed reorder
// honestly instead of claiming success.
async function writeOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
  table: 'phases' | 'tasks' | 'subtasks',
  rows: { id: string; position: number }[],
  order: string[],
): Promise<string | null> {
  const byId = new Map(rows.map((row) => [row.id, row.position]))
  for (const [index, id] of order.entries()) {
    if (byId.get(id) === index) continue
    const { error } = await supabase.from(table).update({ position: index }).eq('id', id)
    if (error) {
      logError(`reorder ${table} failed`, { error })
      return 'Could not reorder — please try again.'
    }
  }
  return null
}

export async function updatePhase(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const title = text(formData, 'title')

  if (!isUuid(id)) return { error: 'That phase could not be found.' }
  if (!title) return { error: 'Enter a phase name.' }
  if (title.length > 200) return { error: 'Keep the phase name under 200 characters.' }

  const supabase = await createClient()
  // One statement: the .select() both proves the row landed and yields the
  // project to revalidate.
  const { data, error } = await supabase
    .from('phases')
    .update({ title })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('update phase failed', { error })
    return { error: 'Could not rename the phase. Please try again.' }
  }
  if (!data) return { error: 'That phase could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  revalidatePath('/focus')
  return { ok: 'Phase renamed.' }
}

export async function setPhaseDueDate(id: string, value: string | null): Promise<void> {
  if (!isUuid(id)) return
  const due = value && DATE_RE.test(value) ? value : null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('phases')
    .update({ due_date: due })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()
  if (error) logError('set phase due date failed', { error })

  if (data?.project_id) {
    revalidatePath(`/projects/${data.project_id}`)
    revalidatePath('/focus')
  }
}

export async function movePhase(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const direction = text(formData, 'direction')

  if (!isUuid(id) || (direction !== 'up' && direction !== 'down')) {
    return { error: 'Invalid request.' }
  }

  const supabase = await createClient()
  const { data: phase } = await supabase
    .from('phases')
    .select('id, project_id')
    .eq('id', id)
    .maybeSingle()
  if (!phase) return { error: 'That phase could not be found.' }

  // Siblings share a project. The order mirrors the page: position, then
  // created_at and id as stable tiebreakers.
  const { data: siblings } = await supabase
    .from('phases')
    .select('id, position, created_at')
    .eq('project_id', phase.project_id)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  const rows = siblings ?? []
  const ids = rows.map((row) => row.id)
  const next = stepOrder(ids, id, direction)
  if (next === ids) return { ok: 'Already at the edge.' }

  const writeError = await writeOrder(supabase, 'phases', rows, next)
  if (writeError) return { error: writeError }

  revalidatePath(`/projects/${phase.project_id}`)
  revalidatePath('/focus')
  return { ok: 'Phase reordered.' }
}

export async function updateTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const title = text(formData, 'title')

  if (!isUuid(id)) return { error: 'That task could not be found.' }
  if (!title) return { error: 'Enter a task title.' }
  if (title.length > 200) return { error: 'Keep the task title under 200 characters.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tasks')
    .update({ title })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('update task failed', { error })
    return { error: 'Could not rename the task. Please try again.' }
  }
  if (!data) return { error: 'That task could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  revalidatePath('/time')
  revalidatePath('/focus')
  return { ok: 'Task renamed.' }
}

export async function setTaskDueDate(id: string, value: string | null): Promise<void> {
  if (!isUuid(id)) return
  const due = value && DATE_RE.test(value) ? value : null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tasks')
    .update({ due_date: due })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()
  if (error) logError('set task due date failed', { error })

  if (data?.project_id) {
    revalidatePath(`/projects/${data.project_id}`)
    revalidatePath('/time')
    revalidatePath('/focus')
  }
}

export async function setTaskDueTime(id: string, value: string | null): Promise<void> {
  if (!isUuid(id)) return
  const time = value && TIME_RE.test(value) ? value : null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tasks')
    .update({ due_time: time })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()
  if (error) logError('set task due time failed', { error })

  if (data?.project_id) {
    revalidatePath(`/projects/${data.project_id}`)
    revalidatePath('/focus')
  }
}

export async function moveTask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const direction = text(formData, 'direction')

  if (!isUuid(id) || (direction !== 'up' && direction !== 'down')) {
    return { error: 'Invalid request.' }
  }

  const supabase = await createClient()
  const { data: task } = await supabase
    .from('tasks')
    .select('id, project_id, phase_id')
    .eq('id', id)
    .maybeSingle()
  if (!task) return { error: 'That task could not be found.' }

  // Tasks order within their (project, phase) pair — a null phase is the
  // project's "unassigned" bucket and orders on its own.
  let query = supabase
    .from('tasks')
    .select('id, position, created_at')
    .eq('project_id', task.project_id)
  query = task.phase_id ? query.eq('phase_id', task.phase_id) : query.is('phase_id', null)
  const { data: siblings } = await query
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  const rows = siblings ?? []
  const ids = rows.map((row) => row.id)
  const next = stepOrder(ids, id, direction)
  if (next === ids) return { ok: 'Already at the edge.' }

  const writeError = await writeOrder(supabase, 'tasks', rows, next)
  if (writeError) return { error: writeError }

  revalidatePath(`/projects/${task.project_id}`)
  revalidatePath('/time')
  revalidatePath('/focus')
  return { ok: 'Task reordered.' }
}

export async function updateSubtask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const title = text(formData, 'title')

  if (!isUuid(id)) return { error: 'That subtask could not be found.' }
  if (!title) return { error: 'Enter a subtask title.' }
  if (title.length > 200) return { error: 'Keep the subtask title under 200 characters.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subtasks')
    .update({ title })
    .eq('id', id)
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('update subtask failed', { error })
    return { error: 'Could not rename the subtask. Please try again.' }
  }
  if (!data) return { error: 'That subtask could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  revalidatePath('/focus')
  return { ok: 'Subtask renamed.' }
}

export async function moveSubtask(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const direction = text(formData, 'direction')

  if (!isUuid(id) || (direction !== 'up' && direction !== 'down')) {
    return { error: 'Invalid request.' }
  }

  const supabase = await createClient()
  const { data: subtask } = await supabase
    .from('subtasks')
    .select('id, project_id, parent_task_id')
    .eq('id', id)
    .maybeSingle()
  if (!subtask) return { error: 'That subtask could not be found.' }

  // Subtasks order within their parent task.
  const { data: siblings } = await supabase
    .from('subtasks')
    .select('id, position, created_at')
    .eq('parent_task_id', subtask.parent_task_id)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  const rows = siblings ?? []
  const ids = rows.map((row) => row.id)
  const next = stepOrder(ids, id, direction)
  if (next === ids) return { ok: 'Already at the edge.' }

  const writeError = await writeOrder(supabase, 'subtasks', rows, next)
  if (writeError) return { error: writeError }

  revalidatePath(`/projects/${subtask.project_id}`)
  revalidatePath('/focus')
  return { ok: 'Subtask reordered.' }
}

// --- Templates & duplication ---------------------------------------------------

// Snapshot a project's setup (name, description, rates) as a reusable template.
// Phases, tasks, and clients are deliberately not copied — a template is a
// starting point, not a clone.
export async function saveProjectAsTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: project } = await supabase
    .from('projects')
    .select('name, description, hourly_rate, fixed_rate')
    .eq('id', id)
    .maybeSingle()
  if (!project) return { error: 'That project could not be found.' }

  const { error } = await supabase.from('project_templates').insert({
    user_id: userId,
    name: project.name,
    description: project.description,
    hourly_rate: project.hourly_rate,
    fixed_rate: project.fixed_rate,
  })

  if (error) {
    logError('save project template failed', { error })
    return { error: 'Could not save the template — please try again.' }
  }

  revalidatePath('/projects')
  return { ok: `"${project.name}" saved as a template.` }
}

export async function deleteProjectTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That template could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_templates')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('delete project template failed', { error })
    return { error: 'Could not delete the template — please try again.' }
  }
  if (!data) return { error: 'That template could not be found.' }

  revalidatePath('/projects')
  return { ok: 'Template deleted.' }
}

// Clone a project including its phases, tasks, and subtasks. Progress resets:
// every copied task starts as `todo` with no due date, and the project itself
// reopens as active — a duplicate is a fresh start with the same shape.
export async function duplicateProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That project could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: project } = await supabase
    .from('projects')
    .select('client_id, name, description, hourly_rate, fixed_rate, service_rate_id, revisions_included, inclusions')
    .eq('id', id)
    .maybeSingle()
  if (!project) return { error: 'That project could not be found.' }

  const { data: newProject, error: projectError } = await supabase
    .from('projects')
    .insert({
      user_id: userId,
      client_id: project.client_id,
      name: `${project.name} (copy)`.slice(0, 200),
      description: project.description,
      status: 'active',
      hourly_rate: project.hourly_rate,
      fixed_rate: project.fixed_rate,
      service_rate_id: project.service_rate_id,
      revisions_included: project.revisions_included,
      inclusions: project.inclusions,
    })
    .select('id')
    .single()
  if (projectError || !newProject) {
    logError('duplicate project failed', { error: projectError })
    return { error: 'Could not duplicate the project — please try again.' }
  }
  const newProjectId = newProject.id as string

  const [{ data: tasks }, { data: subtasks }] = await Promise.all([
    supabase
      .from('tasks')
      .select('id, title, status, phase_id, position')
      .eq('project_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('subtasks')
      .select('id, title, status, parent_task_id, position')
      .eq('project_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
  ])

  // Phases first so tasks can point at their copies. Old→new id maps are built
  // row by row because PostgREST does not guarantee returned order matches
  // the insert order we need for parent lookups.
  const phaseIdMap = new Map<string, string>()
  const oldPhases = await supabase
    .from('phases')
    .select('id, title, position')
    .eq('project_id', id)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
  for (const phase of oldPhases.data ?? []) {
    const { data: copy } = await supabase
      .from('phases')
      .insert({ project_id: newProjectId, title: phase.title, position: phase.position })
      .select('id')
      .single()
    if (copy) phaseIdMap.set(phase.id, copy.id as string)
  }

  const taskIdMap = new Map<string, string>()
  for (const task of tasks ?? []) {
    const { data: copy } = await supabase
      .from('tasks')
      .insert({
        project_id: newProjectId,
        phase_id: task.phase_id ? (phaseIdMap.get(task.phase_id) ?? null) : null,
        title: task.title,
        status: 'todo',
        position: task.position,
      })
      .select('id')
      .single()
    if (copy) taskIdMap.set(task.id, copy.id as string)
  }

  for (const sub of subtasks ?? []) {
    const parentId = taskIdMap.get(sub.parent_task_id)
    if (!parentId) continue
    await supabase.from('subtasks').insert({
      project_id: newProjectId,
      parent_task_id: parentId,
      title: sub.title,
      status: 'todo',
      position: sub.position,
    })
  }

  revalidatePath('/projects')
  revalidatePath(`/projects/${newProjectId}`)
  redirect(`/projects/${newProjectId}`)
}

// --- Revision rounds ------------------------------------------------------------

export async function addProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const projectId = text(formData, 'project_id')
  const note = optionalText(formData, 'note')

  if (!isUuid(projectId)) return { error: 'That project could not be found.' }
  if (note && note.length > 500) return { error: 'Keep the note under 500 characters.' }

  const supabase = await createClient()
  const { data: open } = await supabase
    .from('project_revisions')
    .select('id')
    .eq('project_id', projectId)
    .eq('status', 'open')
    .limit(1)
    .maybeSingle()
  if (open) return { error: 'A revision round is already open. Close it before starting a new one.' }

  const { error } = await supabase.from('project_revisions').insert({
    project_id: projectId,
    note: note || null,
    status: 'open',
  })

  if (error) {
    logError('add project revision failed', { error })
    return { error: 'Could not open the revision round — please try again.' }
  }

  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision round opened.' }
}

export async function closeProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')
  if (!isUuid(id)) return { error: 'That revision could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_revisions')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'open')
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('close project revision failed', { error })
    return { error: 'Could not close the revision round — please try again.' }
  }
  if (!data) return { error: 'That revision round could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision round closed.' }
}

export async function deleteProjectRevision(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const projectId = optionalText(formData, 'project_id')

  if (!isUuid(id)) return { error: 'That revision could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_revisions')
    .delete()
    .eq('id', id)
    .select('project_id')
    .maybeSingle()

  if (error) {
    logError('delete project revision failed', { error })
    return { error: 'Could not remove the revision — please try again.' }
  }
  if (!data) return { error: 'That revision could not be found.' }

  revalidatePath(`/projects/${data.project_id}`)
  if (projectId && isUuid(projectId)) revalidatePath(`/projects/${projectId}`)
  revalidatePath('/portal')
  return { ok: 'Revision removed.' }
}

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
