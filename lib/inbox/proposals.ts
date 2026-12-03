// Executors for AI-proposed inbox actions (Phase 5.2). Each chip the model
// suggested maps to one typed function here that goes through the same
// mutations the UI and API use — scheduleCall, insertInvoiceDraft, plain
// inserts — so an approved proposal can never do anything a human could not
// do by hand. The model supplies only whitelisted params; nothing it emits
// reaches SQL or money tables unvalidated.

import type { SupabaseClient } from '@supabase/supabase-js'
import { scheduleCall } from '@/lib/api-mutations'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { coerceTaxes } from '@/lib/tax'
import { manilaToday } from '@/lib/format'
import { logError } from '@/lib/log'
import { isEmail } from '@/lib/validation'
import type { ProposedAction } from '@/lib/ai/triage'

export type ChipExecution =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; error: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Creates a client from a thread's inbound sender and links the thread.
// Shared by the standalone "create client" proposal card and the AI chip.
export async function createClientForSender(
  supabase: SupabaseClient,
  userId: string,
  threadId: string,
  name: string | null,
): Promise<ChipExecution> {
  const { data: thread } = await supabase
    .from('inbox_threads')
    .select('id, client_id')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!thread) return { ok: false, error: 'That conversation could not be found.' }
  if (thread.client_id) return { ok: false, error: 'This conversation is already linked to a client.' }

  const { data: firstMessage } = await supabase
    .from('inbox_messages')
    .select('from_address')
    .eq('thread_id', threadId)
    .eq('direction', 'inbound')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  const email = (firstMessage?.from_address as string | null) ?? null
  if (!email || !isEmail(email)) {
    return { ok: false, error: 'No sender address was found for this conversation.' }
  }

  const clientName = name?.trim() || email.split('@')[0].replace(/[._-]+/g, ' ')
  const { data: client, error } = await supabase
    .from('clients')
    .insert({ user_id: userId, name: clientName, email })
    .select('id')
    .single()
  if (error || !client) {
    logError('create client from inbox failed', { error })
    return { ok: false, error: 'Could not create the client — please try again.' }
  }

  await supabase.from('inbox_threads').update({ client_id: client.id }).eq('id', threadId)
  return { ok: true, result: { client_id: client.id, client_name: clientName } }
}

async function threadClientId(
  supabase: SupabaseClient,
  userId: string,
  threadId: string,
): Promise<{ clientId: string | null; error?: string }> {
  const { data: thread } = await supabase
    .from('inbox_threads')
    .select('client_id')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!thread) return { clientId: null, error: 'That conversation could not be found.' }
  return { clientId: (thread.client_id as string | null) ?? null }
}

// `dedupeKey` makes the invoice draft idempotent per chip approval attempt.
export async function executeProposedAction(
  supabase: SupabaseClient,
  userId: string,
  threadId: string,
  chip: ProposedAction,
  dedupeKey: string,
): Promise<ChipExecution> {
  switch (chip.kind) {
    case 'create_client':
      return createClientForSender(supabase, userId, threadId, chip.name ?? null)

    case 'book_call': {
      const { clientId, error } = await threadClientId(supabase, userId, threadId)
      if (error) return { ok: false, error }
      if (!clientId) {
        return { ok: false, error: 'Link this conversation to a client before booking a call.' }
      }
      const when = new Date(chip.scheduled_at)
      const maxDate = Date.now() + 366 * 24 * 60 * 60 * 1000
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now() || when.getTime() > maxDate) {
        return { ok: false, error: 'That call time is not in the future.' }
      }
      const result = await scheduleCall(supabase, userId, {
        title: chip.title,
        client_id: clientId,
        scheduled_at: when.toISOString(),
        duration_minutes: chip.duration_minutes ?? undefined,
        notes: 'Booked from an inbox email — review the details.',
      })
      if (!result.ok) return { ok: false, error: result.error }
      return { ok: true, result: { call_id: result.value.id } }
    }

    case 'draft_invoice': {
      const { clientId, error } = await threadClientId(supabase, userId, threadId)
      if (error) return { ok: false, error }
      if (!clientId) {
        return { ok: false, error: 'Link this conversation to a client before drafting an invoice.' }
      }
      const quantity = chip.quantity && chip.quantity > 0 ? chip.quantity : 1
      const unitAmount = chip.unit_amount
      if (!unitAmount || unitAmount <= 0 || unitAmount > 10_000_000) {
        return { ok: false, error: 'That amount could not be used — edit the invoice draft instead.' }
      }
      const { data: profile } = await supabase
        .from('profiles')
        .select('taxes')
        .eq('id', userId)
        .maybeSingle()
      const issueDate = manilaToday()
      const due = new Date(`${issueDate}T00:00:00+08:00`)
      due.setDate(due.getDate() + 14)
      const draft = await insertInvoiceDraft(supabase, {
        userId,
        clientId,
        issueDate,
        dueDate: due.toISOString().slice(0, 10),
        notes: 'Drafted from an inbox email — review before sending.',
        taxes: coerceTaxes(profile?.taxes),
        items: [{ description: chip.description, quantity, unit_rate: unitAmount }],
        status: 'draft',
        automationPeriod: `ai-inbox:${dedupeKey}`,
      })
      if (!draft.ok) return { ok: false, error: draft.error }
      return {
        ok: true,
        result: { invoice_id: draft.id, invoice_number: draft.number, duplicate: draft.duplicate },
      }
    }

    case 'add_todo': {
      const dueDate = chip.due_date && DATE_RE.test(chip.due_date) ? chip.due_date : manilaToday()
      const { data, error } = await supabase
        .from('todos')
        .insert({ user_id: userId, title: chip.title.slice(0, 200), due_date: dueDate })
        .select('id')
        .single()
      if (error || !data) {
        logError('ai todo insert failed', { error })
        return { ok: false, error: 'Could not add the to-do — please try again.' }
      }
      return { ok: true, result: { todo_id: data.id as string } }
    }
  }
}

