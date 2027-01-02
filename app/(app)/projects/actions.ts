'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { normalizeProjectLinkUrl } from '@/lib/project-links'
import { isUuid, money, optionalText, text, type FormState } from '@/lib/validation'
import { parseInclusionsField } from '@/lib/service-rates'
import { planLimitError, resolvePlan } from '@/lib/plans'

const PROJECT_STATUSES = ['active', 'completed', 'on_hold', 'archived']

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

  const plan = await resolvePlan(supabase, data.claims.sub)
  const { count: activeCount } = await supabase
    .from('projects')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'archived')
    .is('archived_at', null)
    .is('deleted_at', null)
  const limitError = planLimitError(plan, 'activeProjects', activeCount ?? 0)
  if (limitError) return { error: limitError }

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
