// Shared write logic for the things external tools create: clients and
// appointments (calls).
//
// Both the server actions and the integration API call these, so the rules —
// which fields are required, what ranges are allowed, and the ownership check on
// a referenced client — are stated once. Duplicating them in the API would let
// the two paths drift, which is the failure this whole layer exists to prevent.
//
// The caller supplies the database client and the owning user id. The actions
// pass their session client (where RLS also applies); the API passes the
// service-role client, which BYPASSES RLS and therefore depends entirely on the
// explicit `user_id` values set here.

import { logError } from '@/lib/log'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isExpenseCategory } from '@/lib/expenses'
import { coerceTaxes, round2 } from '@/lib/tax'
import { insertInvoiceDraft, type DraftInvoiceLine } from '@/lib/invoice-draft'
import { attachmentPathsForProjectIds, removeAttachmentObjects } from '@/lib/attachments-server'
import { isCallStatus } from '@/lib/call'
import { isEmail, isUuid } from '@/lib/validation'
import { isCurrency } from '@/lib/currency'

export type WriteResult<T> =
  | { ok: true; value: T }
  // `status` is only meaningful to the API layer; the actions show the message.
  | { ok: false; status: number; error: string }

function optionalString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length ? text : null
}

// --- Clients -----------------------------------------------------------------

export type ClientInput = {
  name?: unknown
  company?: unknown
  email?: unknown
  address?: unknown
  tax_id?: unknown
  currency?: unknown
  notes?: unknown
}

export async function createClientRecord(
  supabase: SupabaseClient,
  userId: string,
  input: ClientInput,
): Promise<WriteResult<{ id: string }>> {
  const name = optionalString(input.name)
  const email = optionalString(input.email)
  const currency = optionalString(input.currency)

  if (!name) return { ok: false, status: 400, error: 'Client name is required.' }
  if (email && !isEmail(email)) {
    return { ok: false, status: 400, error: 'Enter a valid email address, or leave it blank.' }
  }
  if (currency && !isCurrency(currency)) {
    return { ok: false, status: 400, error: 'Choose a valid currency.' }
  }

  const { data, error } = await supabase
    .from('clients')
    .insert({
      user_id: userId,
      name,
      company: optionalString(input.company),
      email,
      address: optionalString(input.address),
      tax_id: optionalString(input.tax_id),
      currency: currency ? currency.toUpperCase() : undefined,
      notes: optionalString(input.notes),
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('create client failed', { error })
    return { ok: false, status: 500, error: 'Could not save the client — please try again.' }
  }

  return { ok: true, value: { id: data.id as string } }
}

// --- Calls (appointments) ----------------------------------------------------

export type CallInput = {
  title?: unknown
  client_id?: unknown
  /** ISO 8601 instant. Stored UTC; the app renders it in Asia/Manila. */
  scheduled_at?: unknown
  duration_minutes?: unknown
  location?: unknown
  notes?: unknown
}

const DEFAULT_DURATION_MINUTES = 30

export async function scheduleCall(
  supabase: SupabaseClient,
  userId: string,
  input: CallInput,
): Promise<WriteResult<{ id: string }>> {
  const title = optionalString(input.title)
  if (!title) return { ok: false, status: 400, error: 'Give the call a title.' }
  if (title.length > 200) {
    return { ok: false, status: 400, error: 'Keep the title under 200 characters.' }
  }

  const scheduledAt = optionalString(input.scheduled_at)
  if (!scheduledAt) {
    return { ok: false, status: 400, error: 'Provide the start time as an ISO 8601 timestamp.' }
  }
  const when = new Date(scheduledAt)
  if (Number.isNaN(when.getTime())) {
    return { ok: false, status: 400, error: 'That start time could not be read — use an ISO 8601 timestamp.' }
  }

  // `??` rather than `||`, so an explicitly empty value from the form still
  // fails the range check instead of silently becoming the default.
  const rawDuration = input.duration_minutes ?? DEFAULT_DURATION_MINUTES
  const duration = Number(rawDuration)
  if (!Number.isFinite(duration) || duration < 1 || duration > 1440) {
    return { ok: false, status: 400, error: 'Pick a duration between 1 minute and 24 hours.' }
  }

  const clientId = optionalString(input.client_id)
  if (clientId) {
    if (!isUuid(clientId)) return { ok: false, status: 400, error: 'That client could not be found.' }
    // Scoped to the owner, so a caller cannot attach an appointment to someone
    // else's client by guessing an id.
    const { data: client } = await supabase
      .from('clients')
      .select('id, archived_at')
      .eq('id', clientId)
      .eq('user_id', userId)
      .maybeSingle()
    if (!client) return { ok: false, status: 400, error: 'That client could not be found.' }
    if (client.archived_at) {
      return { ok: false, status: 400, error: 'That client is archived — restore them first.' }
    }
  }

  const { data, error } = await supabase
    .from('calls')
    .insert({
      user_id: userId,
      client_id: clientId ?? null,
      title,
      scheduled_at: when.toISOString(),
      duration_minutes: Math.round(duration),
      location: optionalString(input.location),
      notes: optionalString(input.notes),
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('create call failed', { error })
    return { ok: false, status: 500, error: 'Could not schedule the call — please try again.' }
  }

  return { ok: true, value: { id: data.id as string } }
}

// --- Shared lookups -----------------------------------------------------------

// Every mutation that references another record re-checks ownership here: the
// API's admin client bypasses RLS, so "belongs to this user" is enforced by an
// explicit user_id match, never assumed.
async function ownedClient(
  supabase: SupabaseClient,
  userId: string,
  clientId: string,
): Promise<{ id: string; archived: boolean } | null> {
  const { data } = await supabase
    .from('clients')
    .select('id, archived_at')
    .eq('id', clientId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return null
  return { id: data.id as string, archived: Boolean(data.archived_at) }
}

async function ownedProject(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
): Promise<{ id: string; client_id: string } | null> {
  const { data } = await supabase
    .from('projects')
    .select('id, client_id')
    .eq('id', projectId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return null
  return { id: data.id as string, client_id: data.client_id as string }
}

async function ownedTaskProject(
  supabase: SupabaseClient,
  userId: string,
  taskId: string,
): Promise<{ taskId: string; projectId: string } | null> {
  const { data } = await supabase
    .from('tasks')
    .select('id, project:projects!inner(id, user_id)')
    .eq('id', taskId)
    .eq('project.user_id', userId)
    .maybeSingle()
  if (!data) return null
  const project = Array.isArray(data.project) ? data.project[0] : data.project
  if (!project?.id) return null
  return { taskId: data.id as string, projectId: project.id as string }
}

// --- Projects -----------------------------------------------------------------

const PROJECT_STATUSES = new Set(['active', 'completed', 'on_hold', 'archived'])

export type ProjectInput = {
  name?: unknown
  client_id?: unknown
  description?: unknown
  status?: unknown
  hourly_rate?: unknown
  fixed_rate?: unknown
}

function optionalRate(value: unknown): number | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 'invalid'
  return round2(n)
}

export async function createProjectRecord(
  supabase: SupabaseClient,
  userId: string,
  input: ProjectInput,
): Promise<WriteResult<{ id: string }>> {
  const name = optionalString(input.name)
  if (!name) return { ok: false, status: 400, error: 'Project name is required.' }
  if (name.length > 200) return { ok: false, status: 400, error: 'Keep the name under 200 characters.' }

  const clientId = optionalString(input.client_id)
  if (!clientId || !isUuid(clientId)) {
    return { ok: false, status: 400, error: 'Choose a client for this project.' }
  }
  const client = await ownedClient(supabase, userId, clientId)
  if (!client) return { ok: false, status: 400, error: 'That client could not be found.' }
  if (client.archived) {
    return { ok: false, status: 400, error: 'That client is archived — restore them first.' }
  }

  const status = optionalString(input.status) ?? 'active'
  if (!PROJECT_STATUSES.has(status)) {
    return { ok: false, status: 400, error: 'Status must be active, completed, on_hold or archived.' }
  }

  const hourlyRate = optionalRate(input.hourly_rate)
  const fixedRate = optionalRate(input.fixed_rate)
  if (hourlyRate === 'invalid' || fixedRate === 'invalid') {
    return { ok: false, status: 400, error: 'Rates must be non-negative numbers.' }
  }

  const { data, error } = await supabase
    .from('projects')
    .insert({
      user_id: userId,
      client_id: clientId,
      name,
      description: optionalString(input.description),
      status,
      hourly_rate: hourlyRate,
      fixed_rate: fixedRate,
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('api create project failed', { error })
    return { ok: false, status: 500, error: 'Could not save the project — please try again.' }
  }
  return { ok: true, value: { id: data.id as string } }
}

// --- Tasks --------------------------------------------------------------------

const TASK_STATUSES = new Set(['todo', 'in_progress', 'done'])

export type TaskInput = {
  project_id?: unknown
  title?: unknown
  status?: unknown
  phase_id?: unknown
}

export async function createTaskRecord(
  supabase: SupabaseClient,
  userId: string,
  input: TaskInput,
): Promise<WriteResult<{ id: string }>> {
  const projectId = optionalString(input.project_id)
  if (!projectId || !isUuid(projectId)) {
    return { ok: false, status: 400, error: 'Choose a project for this task.' }
  }
  const project = await ownedProject(supabase, userId, projectId)
  if (!project) return { ok: false, status: 400, error: 'That project could not be found.' }

  const title = optionalString(input.title)
  if (!title) return { ok: false, status: 400, error: 'Task title is required.' }
  if (title.length > 200) return { ok: false, status: 400, error: 'Keep the title under 200 characters.' }

  const status = optionalString(input.status) ?? 'todo'
  if (!TASK_STATUSES.has(status)) {
    return { ok: false, status: 400, error: 'Status must be todo, in_progress or done.' }
  }

  const phaseId = optionalString(input.phase_id)
  if (phaseId) {
    if (!isUuid(phaseId)) return { ok: false, status: 400, error: 'That phase could not be found.' }
    const { data: phase } = await supabase
      .from('phases')
      .select('id')
      .eq('id', phaseId)
      .eq('project_id', projectId)
      .maybeSingle()
    if (!phase) return { ok: false, status: 400, error: 'That phase could not be found.' }
  }

  // Same ordering rule as the app: position is the highest in the
  // (project, phase) group plus one; a null phase is its own group.
  let lastQuery = supabase.from('tasks').select('position').eq('project_id', projectId)
  lastQuery = phaseId ? lastQuery.eq('phase_id', phaseId) : lastQuery.is('phase_id', null)
  const { data: last } = await lastQuery.order('position', { ascending: false }).limit(1).maybeSingle()

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      project_id: projectId,
      phase_id: phaseId,
      title,
      status,
      position: ((last?.position as number | undefined) ?? -1) + 1,
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('api create task failed', { error })
    return { ok: false, status: 500, error: 'Could not save the task — please try again.' }
  }
  return { ok: true, value: { id: data.id as string } }
}

// --- Time entries ---------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_ENTRY_MINUTES = 7 * 24 * 60

export type TimeEntryInput = {
  task_id?: unknown
  /** ISO 8601 instants. Interpreted as UTC, unlike the app's Manila wall-clock form. */
  start_time?: unknown
  end_time?: unknown
  note?: unknown
  billable?: unknown
}

export async function createTimeEntryRecord(
  supabase: SupabaseClient,
  userId: string,
  input: TimeEntryInput,
): Promise<WriteResult<{ id: string }>> {
  const taskId = optionalString(input.task_id)
  if (!taskId || !isUuid(taskId)) return { ok: false, status: 400, error: 'Choose a task.' }
  const task = await ownedTaskProject(supabase, userId, taskId)
  if (!task) return { ok: false, status: 400, error: 'That task could not be found.' }

  const startRaw = optionalString(input.start_time)
  const endRaw = optionalString(input.end_time)
  if (!startRaw || !endRaw) {
    return { ok: false, status: 400, error: 'Provide start_time and end_time as ISO 8601 timestamps.' }
  }
  const start = new Date(startRaw)
  const end = new Date(endRaw)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { ok: false, status: 400, error: 'Those timestamps could not be read — use ISO 8601.' }
  }
  const minutes = Math.round((end.getTime() - start.getTime()) / 60000)
  if (minutes <= 0) return { ok: false, status: 400, error: 'The end time must be after the start time.' }
  if (minutes > MAX_ENTRY_MINUTES) {
    return { ok: false, status: 400, error: 'A single entry cannot span more than 7 days.' }
  }

  const { data, error } = await supabase
    .from('time_entries')
    .insert({
      task_id: taskId,
      user_id: userId,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      duration_minutes: minutes,
      note: optionalString(input.note),
      billable: !(input.billable === false || input.billable === 'false'),
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('api create time entry failed', { error })
    return { ok: false, status: 500, error: 'Could not save the time entry — please try again.' }
  }
  return { ok: true, value: { id: data.id as string } }
}

// --- Expenses -------------------------------------------------------------------

export type ExpenseInput = {
  description?: unknown
  category?: unknown
  amount?: unknown
  spent_on?: unknown
  project_id?: unknown
  note?: unknown
}

export async function createExpenseRecord(
  supabase: SupabaseClient,
  userId: string,
  input: ExpenseInput,
): Promise<WriteResult<{ id: string }>> {
  const description = optionalString(input.description)
  if (!description) return { ok: false, status: 400, error: 'Describe the expense.' }

  const category = optionalString(input.category) ?? 'Other'
  if (!isExpenseCategory(category)) {
    return { ok: false, status: 400, error: `Category must be one of the supported values.` }
  }

  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, error: 'Enter an amount greater than zero.' }
  }

  const spentOn = optionalString(input.spent_on)
  if (spentOn && !DATE_RE.test(spentOn)) {
    return { ok: false, status: 400, error: 'spent_on must be a YYYY-MM-DD date.' }
  }

  const projectId = optionalString(input.project_id)
  if (projectId) {
    if (!isUuid(projectId)) return { ok: false, status: 400, error: 'That project could not be found.' }
    const project = await ownedProject(supabase, userId, projectId)
    if (!project) return { ok: false, status: 400, error: 'That project could not be found.' }
  }

  const { data, error } = await supabase
    .from('expenses')
    .insert({
      user_id: userId,
      project_id: projectId ?? null,
      category,
      description,
      amount: round2(amount),
      spent_on: spentOn ?? undefined,
      note: optionalString(input.note),
    })
    .select('id')
    .single()

  if (error || !data) {
    logError('api create expense failed', { error })
    return { ok: false, status: 500, error: 'Could not save the expense — please try again.' }
  }
  return { ok: true, value: { id: data.id as string } }
}

// --- Invoices (create only — issued invoices are never mutated by the API) -----

export type InvoiceInput = {
  client_id?: unknown
  project_id?: unknown
  issue_date?: unknown
  due_date?: unknown
  notes?: unknown
  lines?: unknown
}

const MAX_INVOICE_LINES = 100

type LineError = { ok: false; status: number; error: string }

function parseInvoiceLines(raw: unknown): DraftInvoiceLine[] | LineError {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_INVOICE_LINES) {
    return { ok: false, status: 400, error: `lines must be an array of 1-${MAX_INVOICE_LINES} items.` }
  }
  const items: DraftInvoiceLine[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, status: 400, error: 'Each line needs a numeric quantity and unit_rate.' }
    }
    const line = entry as { description?: unknown; quantity?: unknown; unit_rate?: unknown }
    const description = typeof line.description === 'string' ? line.description.trim().slice(0, 200) : ''
    const quantity = Number(line.quantity)
    const unitRate = Number(line.unit_rate)
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
      return { ok: false, status: 400, error: 'A line has an invalid quantity.' }
    }
    if (!Number.isFinite(unitRate) || unitRate < 0) {
      return { ok: false, status: 400, error: 'A line has an invalid rate.' }
    }
    items.push({ description: description || 'Item', quantity: round2(quantity), unit_rate: round2(unitRate) })
  }
  return items
}

export async function createInvoiceRecord(
  supabase: SupabaseClient,
  userId: string,
  input: InvoiceInput,
): Promise<WriteResult<{ id: string; number: string }>> {
  const clientId = optionalString(input.client_id)
  if (!clientId || !isUuid(clientId)) {
    return { ok: false, status: 400, error: 'Choose a client for this invoice.' }
  }
  const client = await ownedClient(supabase, userId, clientId)
  if (!client) return { ok: false, status: 400, error: 'That client could not be found.' }
  if (client.archived) {
    return { ok: false, status: 400, error: 'That client is archived — restore them first.' }
  }

  const issueDate = optionalString(input.issue_date)
  if (!issueDate || !DATE_RE.test(issueDate)) {
    return { ok: false, status: 400, error: 'issue_date must be a YYYY-MM-DD date.' }
  }
  const dueDate = optionalString(input.due_date)
  if (dueDate && !DATE_RE.test(dueDate)) {
    return { ok: false, status: 400, error: 'due_date must be a YYYY-MM-DD date.' }
  }

  const projectId = optionalString(input.project_id)
  if (projectId) {
    if (!isUuid(projectId)) return { ok: false, status: 400, error: 'That project could not be found.' }
    const project = await ownedProject(supabase, userId, projectId)
    if (!project) return { ok: false, status: 400, error: 'That project could not be found.' }
  }

  const parsed = parseInvoiceLines(input.lines)
  if (!Array.isArray(parsed)) return parsed

  const { data: profile } = await supabase.from('profiles').select('taxes').eq('id', userId).maybeSingle()

  const draft = await insertInvoiceDraft(supabase, {
    userId,
    clientId,
    projectId: projectId ?? null,
    issueDate,
    dueDate,
    notes: optionalString(input.notes),
    taxes: coerceTaxes(profile?.taxes),
    items: parsed,
    status: 'draft',
  })
  if (!draft.ok) return { ok: false, status: 500, error: draft.error }
  return { ok: true, value: { id: draft.id, number: draft.number } }
}

// --- Client update/delete --------------------------------------------------------

const CLIENT_FIELDS = ['name', 'company', 'email', 'address', 'tax_id', 'currency', 'notes'] as const

export async function updateClientRecord(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  input: Record<string, unknown>,
): Promise<WriteResult<{ id: string }>> {
  if (!isUuid(id)) return { ok: false, status: 400, error: 'That client could not be found.' }

  const updates: Record<string, string | null> = {}
  for (const field of CLIENT_FIELDS) {
    if (!(field in input)) continue
    const value = input[field] === null ? null : optionalString(input[field])
    if (field === 'name' && !value) {
      return { ok: false, status: 400, error: 'Client name is required.' }
    }
    if (field === 'email' && value && !isEmail(value)) {
      return { ok: false, status: 400, error: 'Enter a valid email address, or leave it blank.' }
    }
    if (field === 'currency' && value && !isCurrency(value)) {
      return { ok: false, status: 400, error: 'Choose a valid currency.' }
    }
    updates[field] = field === 'currency' && value ? value.toUpperCase() : value
  }
  if (Object.keys(updates).length === 0) {
    return { ok: false, status: 400, error: 'Nothing to update.' }
  }

  const { data, error } = await supabase
    .from('clients')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('api update client failed', { error })
    return { ok: false, status: 500, error: 'Could not save the client — please try again.' }
  }
  if (!data) return { ok: false, status: 404, error: 'That client could not be found.' }
  return { ok: true, value: { id: data.id as string } }
}

export async function deleteClientRecord(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<WriteResult<{ id: string }>> {
  if (!isUuid(id)) return { ok: false, status: 400, error: 'That client could not be found.' }

  const { data: client } = await supabase
    .from('clients')
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (!client) return { ok: false, status: 404, error: 'That client could not be found.' }

  // Same cleanup order as the app action: storage objects first, then the row
  // whose cascade drops the attachment metadata.
  const { data: projects } = await supabase.from('projects').select('id').eq('client_id', id)
  await removeAttachmentObjects(
    supabase,
    await attachmentPathsForProjectIds(supabase, (projects ?? []).map((p) => p.id as string)),
  )

  const { error } = await supabase.from('clients').delete().eq('id', id).eq('user_id', userId)
  if (error) {
    if (error.code === '23503') {
      return { ok: false, status: 409, error: 'This client has invoices. Void or delete those first.' }
    }
    logError('api delete client failed', { error })
    return { ok: false, status: 500, error: 'Could not delete the client — please try again.' }
  }
  return { ok: true, value: { id } }
}

// --- Call update/delete -----------------------------------------------------------

export async function updateCallRecord(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  input: Record<string, unknown>,
): Promise<WriteResult<{ id: string }>> {
  if (!isUuid(id)) return { ok: false, status: 400, error: 'That call could not be found.' }

  const { data: current } = await supabase
    .from('calls')
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (!current) return { ok: false, status: 404, error: 'That call could not be found.' }

  const updates: Record<string, unknown> = {}

  if ('title' in input) {
    const title = optionalString(input.title)
    if (!title) return { ok: false, status: 400, error: 'Give the call a title.' }
    if (title.length > 200) return { ok: false, status: 400, error: 'Keep the title under 200 characters.' }
    updates.title = title
  }
  if ('scheduled_at' in input) {
    const raw = optionalString(input.scheduled_at)
    const when = raw ? new Date(raw) : null
    if (!when || Number.isNaN(when.getTime())) {
      return { ok: false, status: 400, error: 'scheduled_at must be an ISO 8601 timestamp.' }
    }
    updates.scheduled_at = when.toISOString()
  }
  if ('duration_minutes' in input) {
    const duration = Number(input.duration_minutes)
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
      return { ok: false, status: 400, error: 'duration_minutes must be an integer between 1 and 1440.' }
    }
    updates.duration_minutes = duration
  }
  if ('location' in input) updates.location = optionalString(input.location)
  if ('notes' in input) updates.notes = optionalString(input.notes)
  if ('status' in input) {
    if (!isCallStatus(input.status)) {
      return { ok: false, status: 400, error: 'Status must be scheduled, completed or cancelled.' }
    }
    updates.status = input.status
  }
  if ('client_id' in input) {
    const clientId = optionalString(input.client_id)
    if (clientId) {
      if (!isUuid(clientId)) return { ok: false, status: 400, error: 'That client could not be found.' }
      const client = await ownedClient(supabase, userId, clientId)
      if (!client) return { ok: false, status: 400, error: 'That client could not be found.' }
      if (client.archived) {
        return { ok: false, status: 400, error: 'That client is archived — restore them first.' }
      }
    }
    updates.client_id = clientId
  }

  if (Object.keys(updates).length === 0) {
    return { ok: false, status: 400, error: 'Nothing to update.' }
  }

  const { error } = await supabase.from('calls').update(updates).eq('id', id).eq('user_id', userId)
  if (error) {
    logError('api update call failed', { error })
    return { ok: false, status: 500, error: 'Could not save the call — please try again.' }
  }
  return { ok: true, value: { id } }
}

export async function deleteCallRecord(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<WriteResult<{ id: string }>> {
  if (!isUuid(id)) return { ok: false, status: 400, error: 'That call could not be found.' }

  const { data, error } = await supabase
    .from('calls')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('api delete call failed', { error })
    return { ok: false, status: 500, error: 'Could not delete the call — please try again.' }
  }
  if (!data) return { ok: false, status: 404, error: 'That call could not be found.' }
  return { ok: true, value: { id } }
}
