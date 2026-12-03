import type { NextRequest } from 'next/server'
import {
  bareAddress,
  cleanSubject,
  downloadAttachment,
  fetchReceivedEmail,
  headerValue,
  htmlToText,
  listReceivedAttachments,
  messageIdTokens,
  snippet,
  verifySvixSignature,
} from '@/lib/inbound-email'
import {
  ATTACHMENT_BUCKET,
  MAX_ATTACHMENT_BYTES,
  buildAttachmentPath,
  isAllowedMimeType,
} from '@/lib/attachments'
import { logError, logInfo, logWarn } from '@/lib/log'
import { triageInboundEmail } from '@/lib/ai/triage'
import { createAdminClient } from '@/lib/supabase/admin'

// Resend POSTs `email.received` events here. The payload is metadata-only —
// we verify the svix signature, resolve which user's inbox address was
// addressed, then pull the body and attachments from the receiving API.
// Everything is idempotent: (user_id, resend_id) is unique, and replies are
// filed into the thread their In-Reply-To/References headers point at.

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type ReceivedEvent = {
  type?: string
  data?: {
    email_id?: string
    from?: string
    to?: string | string[]
    subject?: string
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status })
}

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  if (!secret) {
    logError('resend inbound webhook hit without RESEND_WEBHOOK_SECRET')
    return json({ error: 'Webhook is not configured.' }, 503)
  }

  const rawBody = await request.text()
  const verified = verifySvixSignature({
    rawBody,
    svixId: request.headers.get('svix-id'),
    svixTimestamp: request.headers.get('svix-timestamp'),
    svixSignature: request.headers.get('svix-signature'),
    secret,
  })
  if (!verified) return json({ error: 'Invalid signature.' }, 401)

  let event: ReceivedEvent
  try {
    event = JSON.parse(rawBody) as ReceivedEvent
  } catch {
    return json({ error: 'Invalid JSON.' }, 400)
  }

  // We only subscribe to (and only act on) inbound mail events.
  if (event.type !== 'email.received') return json({ ok: true, ignored: event.type ?? 'unknown' })

  const emailId = event.data?.email_id
  if (!emailId) return json({ error: 'Missing email_id.' }, 400)

  const supabase = createAdminClient()

  // The webhook `to` is metadata; the receiving API's `to` is authoritative.
  const received = await fetchReceivedEmail(emailId)
  if (!received) {
    // 500 so Resend retries — the body may simply not be ready yet.
    return json({ error: 'Could not fetch the received email.' }, 500)
  }

  const recipients = (Array.isArray(received.to) ? received.to : [received.to ?? ''])
    .map(bareAddress)
    .filter(Boolean)
  if (recipients.length === 0) {
    logWarn('inbound email had no usable recipient', { emailId })
    return json({ ok: true, ignored: 'no-recipient' })
  }

  const { data: owners } = await supabase
    .from('profiles')
    .select('id, inbox_address')
    .in('inbox_address', recipients)
  const ownerIds = ((owners ?? []) as { id: string }[]).map((row) => row.id)
  if (ownerIds.length === 0) {
    logInfo('inbound email addressed to no WorkSprout inbox', { emailId })
    return json({ ok: true, ignored: 'unknown-recipient' })
  }

  const fromAddress = bareAddress(received.from ?? event.data?.from)
  const subject = received.subject ?? event.data?.subject ?? ''
  const bodyText =
    received.text?.trim() || (received.html ? htmlToText(received.html) : '')
  const bodyHtml = received.html ?? null
  const messageIdHeader = headerValue(received.headers, 'message-id')
  const inReplyTo = headerValue(received.headers, 'in-reply-to')
  const references = headerValue(received.headers, 'references')
  const autoSubmitted = headerValue(received.headers, 'auto-submitted')

  const results: string[] = []

  for (const userId of ownerIds) {
    // Dedupe: Resend retries the webhook until it sees a 2xx.
    const { data: existing } = await supabase
      .from('inbox_messages')
      .select('id')
      .eq('user_id', userId)
      .eq('resend_id', emailId)
      .maybeSingle()
    if (existing) {
      results.push(`${userId}:duplicate`)
      continue
    }

    // Match the sender to a client for context; unknown senders get a
    // proposed "create client" action the user can confirm in the UI.
    let clientId: string | null = null
    if (fromAddress) {
      const { data: client } = await supabase
        .from('clients')
        .select('id')
        .eq('user_id', userId)
        .ilike('email', fromAddress.replace(/[\\%_]/g, (m) => `\\${m}`))
        .limit(1)
        .maybeSingle()
      clientId = (client as { id: string } | null)?.id ?? null
    }

    // Thread: the newest message whose Message-ID appears in the reply chain.
    const tokens = [...messageIdTokens(inReplyTo), ...messageIdTokens(references)]
    let threadId: string | null = null
    if (tokens.length > 0) {
      const { data: match } = await supabase
        .from('inbox_messages')
        .select('thread_id')
        .eq('user_id', userId)
        .in('message_id', tokens)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      threadId = (match as { thread_id: string } | null)?.thread_id ?? null
    }

    // Fallback for replies to our own outbound mail, whose RFC Message-ID we
    // may not have captured: same cleaned subject + same matched client.
    if (!threadId && clientId && subject) {
      const cleaned = cleanSubject(subject)
      const { data: match } = await supabase
        .from('inbox_threads')
        .select('id')
        .eq('user_id', userId)
        .eq('client_id', clientId)
        .ilike('subject', cleaned.replace(/[\\%_]/g, (m) => `\\${m}`))
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      threadId = (match as { id: string } | null)?.id ?? null
    }

    if (!threadId) {
      const { data: thread, error: threadError } = await supabase
        .from('inbox_threads')
        .insert({
          user_id: userId,
          subject: cleanSubject(subject) || subject || '(no subject)',
          client_id: clientId,
          unread: true,
          last_message_at: new Date().toISOString(),
          last_snippet: snippet(bodyText),
        })
        .select('id')
        .single()
      if (threadError || !thread) {
        logError('inbox thread insert failed', { error: threadError, userId, emailId })
        results.push(`${userId}:thread-error`)
        continue
      }
      threadId = thread.id as string

      if (!clientId && fromAddress) {
        await supabase.from('inbox_actions').insert({
          user_id: userId,
          thread_id: threadId,
          kind: 'create_client',
          payload: { email: fromAddress, name: null },
        })
      }
    } else {
      await supabase
        .from('inbox_threads')
        .update({
          unread: true,
          last_message_at: new Date().toISOString(),
          last_snippet: snippet(bodyText),
        })
        .eq('id', threadId)
        .eq('user_id', userId)
    }

    const { data: message, error: messageError } = await supabase
      .from('inbox_messages')
      .insert({
        thread_id: threadId,
        user_id: userId,
        direction: 'inbound',
        from_address: fromAddress || null,
        to_address: recipients.join(', '),
        subject,
        body_text: bodyText || null,
        body_html: bodyHtml,
        message_id: messageIdHeader,
        in_reply_to: inReplyTo,
        reference_ids: references,
        resend_id: emailId,
      })
      .select('id')
      .single()
    if (messageError || !message) {
      // 23505 = a concurrent retry already filed it — fine.
      if (messageError?.code === '23505') {
        results.push(`${userId}:duplicate`)
        continue
      }
      logError('inbox message insert failed', { error: messageError, userId, emailId })
      results.push(`${userId}:message-error`)
      continue
    }

    await storeInboundAttachments(supabase, userId, message.id as string, emailId)

    // AI triage (5.2): summarize, draft a reply, propose actions. Never
    // throws and never blocks filing — a model outage just means no panel.
    await triageInboundEmail(supabase, {
      userId,
      threadId: threadId,
      messageId: message.id as string,
      fromAddress: fromAddress || null,
      autoSubmitted,
      subject,
      bodyText: bodyText || null,
      clientName: null,
    })

    results.push(`${userId}:filed`)
  }

  return json({ ok: true, results })
}

// Downloads each attachment from Resend and stores it in the private bucket,
// filing an attachments row against the message. Files outside the bucket's
// mime/size policy are skipped with a warning rather than failing the webhook.
async function storeInboundAttachments(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string,
  messageId: string,
  emailId: string,
) {
  const list = await listReceivedAttachments(emailId)
  for (const item of list) {
    const mime = item.content_type ?? 'application/octet-stream'
    const filename = item.filename?.trim() || `attachment-${item.id}`
    const size = item.size ?? 0

    if (!isAllowedMimeType(mime)) {
      logWarn('inbound attachment skipped: mime type not allowed', { emailId, mime, filename })
      continue
    }
    if (size > MAX_ATTACHMENT_BYTES) {
      logWarn('inbound attachment skipped: too large', { emailId, size, filename })
      continue
    }
    if (!item.download_url) continue

    const downloaded = await downloadAttachment(item.download_url)
    if (!downloaded || downloaded.bytes.length === 0) {
      logWarn('inbound attachment download failed', { emailId, filename })
      continue
    }

    const path = buildAttachmentPath(userId, 'message', messageId, filename)
    const { error: uploadError } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, downloaded.bytes, {
        contentType: mime,
        upsert: false,
      })
    if (uploadError) {
      logError('inbound attachment upload failed', { error: uploadError, emailId, filename })
      continue
    }

    const { error: rowError } = await supabase.from('attachments').insert({
      user_id: userId,
      message_id: messageId,
      name: filename,
      path,
      mime_type: mime,
      size_bytes: downloaded.bytes.length,
    })
    if (rowError) {
      logError('inbound attachment row insert failed', { error: rowError, emailId, filename })
      await supabase.storage.from(ATTACHMENT_BUCKET).remove([path])
    }
  }
}
