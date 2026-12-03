'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail, textToHtml } from '@/lib/email'
import { cleanSubject } from '@/lib/inbound-email'
import { logError } from '@/lib/log'
import { isEmail, isUuid, optionalText, text, type FormState } from '@/lib/validation'
import { executeProposedAction } from '@/lib/inbox/proposals'
import type { ProposedAction } from '@/lib/ai/triage'

async function session() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub as string | undefined
  return { supabase, userId: userId ?? null }
}

export async function markThreadRead(threadId: string): Promise<void> {
  if (!isUuid(threadId)) return
  const { supabase } = await session()
  await supabase.from('inbox_threads').update({ unread: false }).eq('id', threadId)
  revalidatePath('/inbox')
}

// Confirms the "create client" proposal the webhook files for unknown senders.
export async function createClientFromThread(_prev: FormState, formData: FormData): Promise<FormState> {
  const threadId = text(formData, 'thread_id')
  const name = optionalText(formData, 'name')
  if (!isUuid(threadId)) return { error: 'That conversation could not be found.' }

  const { supabase, userId } = await session()
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: thread } = await supabase
    .from('inbox_threads')
    .select('id, client_id')
    .eq('id', threadId)
    .maybeSingle()
  if (!thread) return { error: 'That conversation could not be found.' }
  if (thread.client_id) return { error: 'This conversation is already linked to a client.' }

  // The sender's address lives on the first inbound message (and the proposal
  // payload as a fallback).
  const { data: firstMessage } = await supabase
    .from('inbox_messages')
    .select('from_address')
    .eq('thread_id', threadId)
    .eq('direction', 'inbound')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  const { data: action } = await supabase
    .from('inbox_actions')
    .select('id, payload')
    .eq('thread_id', threadId)
    .eq('kind', 'create_client')
    .eq('status', 'proposed')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const email =
    firstMessage?.from_address ??
    ((action?.payload as { email?: string } | null)?.email ?? null)
  if (!email || !isEmail(email)) {
    return { error: 'No sender address was found for this conversation.' }
  }

  const clientName = name ?? email.split('@')[0].replace(/[._-]+/g, ' ')
  const { data: client, error } = await supabase
    .from('clients')
    .insert({ user_id: userId, name: clientName, email })
    .select('id')
    .single()
  if (error || !client) {
    logError('create client from inbox failed', { error })
    return { error: 'Could not create the client — please try again.' }
  }

  await supabase.from('inbox_threads').update({ client_id: client.id }).eq('id', threadId)
  if (action) {
    await supabase
      .from('inbox_actions')
      .update({ status: 'executed', result: { client_id: client.id } })
      .eq('id', action.id)
  }

  revalidatePath(`/inbox/${threadId}`)
  revalidatePath('/inbox')
  revalidatePath('/clients')
  return { ok: `Client “${clientName}” created.` }
}

export async function dismissInboxAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That action could not be found.' }

  const { supabase } = await session()
  const { error } = await supabase
    .from('inbox_actions')
    .update({ status: 'dismissed' })
    .eq('id', id)
    .eq('status', 'proposed')
  if (error) return { error: 'Could not dismiss that — please try again.' }

  revalidatePath('/inbox', 'layout')
  return { ok: 'Dismissed.' }
}

// Sends a threaded reply: From the user's inbox address, In-Reply-To/References
// pointing at the latest message that carried an RFC Message-ID, and the
// outbound copy filed back into the thread so the conversation stays whole.
export async function sendInboxReply(_prev: FormState, formData: FormData): Promise<FormState> {
    const threadId = text(formData, 'thread_id')
    const body = text(formData, 'body')
    if (!body) return { error: 'Write a reply first.' }
    if (body.length > 20000) return { error: 'That reply is too long.' }
    if (!isUuid(threadId)) return { error: 'That conversation could not be found.' }
    if (!emailConfigured()) {
      return { error: 'Email is not configured yet — add RESEND_API_KEY and EMAIL_FROM.' }
    }

    const { supabase, userId } = await session()
    if (!userId) return { error: 'Your session expired — sign in again.' }

    const { data: thread } = await supabase
      .from('inbox_threads')
      .select('id, subject')
      .eq('id', threadId)
      .maybeSingle()
    if (!thread) return { error: 'That conversation could not be found.' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('inbox_address')
      .eq('id', userId)
      .maybeSingle()
    const fromAddress = profile?.inbox_address as string | null

    // Reply goes to the most recent inbound sender; threading headers point at
    // the newest message that has an RFC Message-ID (ours or theirs).
    const [{ data: lastInbound }, { data: lastThreaded }] = await Promise.all([
      supabase
        .from('inbox_messages')
        .select('from_address')
        .eq('thread_id', threadId)
        .eq('direction', 'inbound')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('inbox_messages')
        .select('message_id, reference_ids')
        .eq('thread_id', threadId)
        .not('message_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    const toAddress = lastInbound?.from_address as string | null
    if (!toAddress || !isEmail(toAddress)) {
      return { error: 'No reply address was found for this conversation.' }
    }

    const inReplyTo = (lastThreaded?.message_id as string | null) ?? null
    const references = inReplyTo
      ? `${((lastThreaded?.reference_ids as string | null) ?? '').trim()} ${inReplyTo}`.trim()
      : null
    const subject = `Re: ${cleanSubject(thread.subject as string) || 'your message'}`
    const html = textToHtml(body)
    // Our own RFC Message-ID, stored on the outbound row so the client's next
    // reply threads back here even before Resend echoes headers to us.
    const ownMessageId = `<${crypto.randomUUID()}@in.worksprout.app>`

    const sent = await sendEmail({
      from: fromAddress ?? undefined,
      to: toAddress,
      subject,
      html,
      text: body,
      replyTo: fromAddress ?? undefined,
      headers: {
        ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}),
        ...(references ? { References: references } : {}),
      },
    })
    if (!sent.ok) return { error: sent.error }

    const { error: insertError } = await supabase.from('inbox_messages').insert({
      thread_id: threadId,
      user_id: userId,
      direction: 'outbound',
      from_address: fromAddress,
      to_address: toAddress,
      subject,
      body_text: body,
      body_html: html,
      message_id: ownMessageId,
      in_reply_to: inReplyTo,
      reference_ids: references,
    })
    if (insertError) {
      // The email already went out — log loudly but don't fail the user.
      logError('outbound inbox message insert failed', { error: insertError, threadId })
    }

    await supabase
      .from('inbox_threads')
      .update({
        unread: false,
        last_message_at: new Date().toISOString(),
        last_snippet: body.replace(/\s+/g, ' ').trim().slice(0, 140),
      })
      .eq('id', threadId)

    revalidatePath(`/inbox/${threadId}`)
    revalidatePath('/inbox')
    return { ok: 'Reply sent.' }
}

// --- AI triage chips (Phase 5.2) ---------------------------------------------
// The model's proposals live inside the triage action's payload as
// proposed_actions[]; approving one runs it through the typed executors in
// lib/inbox/proposals and writes the outcome back onto the chip. Nothing
// executes without this explicit click.

// Stored loosely (not the ProposedAction union) so status patches can be
// merged back without fighting discriminated-union spreads.
type StoredChip = {
  kind: string
  status?: 'proposed' | 'approved' | 'dismissed' | 'failed'
  result?: unknown
  error?: string
  [key: string]: unknown
}

async function loadTriageAction(supabase: Awaited<ReturnType<typeof session>>['supabase'], actionId: string) {
  const { data } = await supabase
    .from('inbox_actions')
    .select('id, thread_id, kind, payload')
    .eq('id', actionId)
    .eq('kind', 'triage')
    .maybeSingle()
  return data as { id: string; thread_id: string; payload: { proposed_actions?: StoredChip[] } | null } | null
}

async function setChipStatus(
  supabase: Awaited<ReturnType<typeof session>>['supabase'],
  action: { id: string; payload: { proposed_actions?: StoredChip[] } | null },
  index: number,
  patch: Partial<StoredChip>,
) {
  const chips = [...(action.payload?.proposed_actions ?? [])]
  if (!chips[index]) return false
  chips[index] = { ...chips[index], ...patch }
  await supabase
    .from('inbox_actions')
    .update({ payload: { ...(action.payload ?? {}), proposed_actions: chips } })
    .eq('id', action.id)
  return true
}

export async function approveInboxChip(_prev: FormState, formData: FormData): Promise<FormState> {
  const actionId = text(formData, 'action_id')
  const index = Number(text(formData, 'chip_index'))
  if (!isUuid(actionId) || !Number.isInteger(index) || index < 0) {
    return { error: 'That suggestion could not be found.' }
  }

  const { supabase, userId } = await session()
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const action = await loadTriageAction(supabase, actionId)
  const chip = action?.payload?.proposed_actions?.[index]
  if (!action || !chip) return { error: 'That suggestion could not be found.' }
  if (!['create_client', 'book_call', 'draft_invoice', 'add_todo'].includes(chip.kind)) {
    return { error: 'That suggestion type is not supported.' }
  }
  if (chip.status && chip.status !== 'proposed') {
    return { error: 'That suggestion was already handled.' }
  }

  const params: Record<string, unknown> = { ...chip }
  delete params.status
  delete params.result
  delete params.error
  const execution = await executeProposedAction(
    supabase,
    userId,
    action.thread_id,
    params as ProposedAction,
    `${action.id}:${index}`,
  )

  await setChipStatus(supabase, action, index, execution.ok
    ? { status: 'approved', result: execution.result }
    : { status: 'failed', error: execution.error })

  revalidatePath(`/inbox/${action.thread_id}`)
  revalidatePath('/inbox')
  revalidatePath('/focus')
  revalidatePath('/clients')
  revalidatePath('/invoices')
  if (!execution.ok) return { error: execution.error }
  return { ok: 'Done.' }
}

export async function dismissInboxChip(_prev: FormState, formData: FormData): Promise<FormState> {
  const actionId = text(formData, 'action_id')
  const index = Number(text(formData, 'chip_index'))
  if (!isUuid(actionId) || !Number.isInteger(index) || index < 0) {
    return { error: 'That suggestion could not be found.' }
  }

  const { supabase } = await session()
  const action = await loadTriageAction(supabase, actionId)
  const chip = action?.payload?.proposed_actions?.[index]
  if (!action || !chip) return { error: 'That suggestion could not be found.' }
  if (chip.status && chip.status !== 'proposed') {
    return { error: 'That suggestion was already handled.' }
  }

  await setChipStatus(supabase, action, index, { status: 'dismissed' })
  revalidatePath(`/inbox/${action.thread_id}`)
  return { ok: 'Dismissed.' }
}
