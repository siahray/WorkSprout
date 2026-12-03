import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { emailConfigured } from '@/lib/email'
import { fileExtension, formatBytes } from '@/lib/attachments'
import { formatDateTime } from '@/lib/format'
import { btnGhost, card, meta } from '@/lib/ui'
import { markThreadRead } from '../actions'
import { CreateClientCard } from './create-client-card'
import { MarkThreadRead } from './mark-read'
import { ReplyForm } from './reply-form'
import { TriagePanel } from './triage-panel'
import type { ProposedAction } from '@/lib/ai/triage'

export const metadata: Metadata = {
  title: 'Conversation · WorkSprout',
}

type ThreadRow = {
  id: string
  subject: string
  unread: boolean
  client_id: string | null
  clients: { name: string; email: string | null }[] | null
}

type MessageRow = {
  id: string
  direction: 'inbound' | 'outbound'
  from_address: string | null
  to_address: string | null
  subject: string | null
  body_text: string | null
  created_at: string
}

type AttachmentRow = {
  id: string
  message_id: string
  name: string
  mime_type: string | null
  size_bytes: number
}

type ActionRow = {
  id: string
  kind: string
  status: string
  payload: { email?: string | null; name?: string | null } | null
}

export default async function InboxThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const { data: threadData } = await supabase
    .from('inbox_threads')
    .select('id, subject, unread, client_id, clients(name, email)')
    .eq('id', id)
    .maybeSingle()
  const thread = threadData as ThreadRow | null
  if (!thread) notFound()

  const [{ data: messagesData }, { data: actionsData }, { data: triageData }] = await Promise.all([
    supabase
      .from('inbox_messages')
      .select('id, direction, from_address, to_address, subject, body_text, created_at')
      .eq('thread_id', thread.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('inbox_actions')
      .select('id, kind, status, payload')
      .eq('thread_id', thread.id)
      .eq('status', 'proposed'),
    supabase
      .from('inbox_actions')
      .select('id, payload')
      .eq('thread_id', thread.id)
      .eq('kind', 'triage')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const messages = (messagesData ?? []) as MessageRow[]
  const actions = (actionsData ?? []) as ActionRow[]
  const createClientAction = actions.find((a) => a.kind === 'create_client') ?? null

  type TriagePayload = {
    intent?: string
    is_lead?: boolean
    urgency?: string
    summary?: string
    reply_draft?: string
    proposed_actions?: (ProposedAction & {
      status?: 'proposed' | 'approved' | 'dismissed' | 'failed'
      result?: Record<string, unknown> | null
      error?: string | null
    })[]
  }
  const triagePayload = (triageData?.payload ?? null) as TriagePayload | null

  const messageIds = messages.map((m) => m.id)
  const { data: attachmentsData } = messageIds.length
    ? await supabase
        .from('attachments')
        .select('id, message_id, name, mime_type, size_bytes')
        .in('message_id', messageIds)
        .order('created_at', { ascending: true })
    : { data: [] }
  const attachmentsByMessage = new Map<string, AttachmentRow[]>()
  for (const attachment of (attachmentsData ?? []) as AttachmentRow[]) {
    const list = attachmentsByMessage.get(attachment.message_id) ?? []
    list.push(attachment)
    attachmentsByMessage.set(attachment.message_id, list)
  }

  const canReply = emailConfigured()

  return (
    <>
      {thread.unread && <MarkThreadRead threadId={thread.id} onRead={markThreadRead} />}
      <PageHeader
        title={thread.subject}
        description={
          thread.clients?.[0]
            ? `${thread.clients[0].name}${thread.clients[0].email ? ` · ${thread.clients[0].email}` : ''}`
            : 'Unknown sender — not linked to a client yet.'
        }
      >
        <Link href="/inbox" className={`${btnGhost} px-3 py-1.5! text-sm`}>
          ← Inbox
        </Link>
      </PageHeader>

      {triagePayload && (
        <TriagePanel
          actionId={triageData!.id as string}
          intent={triagePayload.intent ?? 'other'}
          isLead={triagePayload.is_lead === true}
          urgency={triagePayload.urgency ?? 'normal'}
          summary={triagePayload.summary ?? ''}
          replyDraft={triagePayload.reply_draft ?? ''}
          chips={triagePayload.proposed_actions ?? []}
        />
      )}

      {createClientAction && (
        <CreateClientCard
          threadId={thread.id}
          actionId={createClientAction.id}
          suggestedEmail={createClientAction.payload?.email ?? null}
        />
      )}

      <div className="space-y-4">
        {messages.map((message) => {
          const files = attachmentsByMessage.get(message.id) ?? []
          const inbound = message.direction === 'inbound'
          return (
            <article key={message.id} className={`${card} px-5 py-4`}>
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                    inbound ? 'bg-mango/15 text-ink' : 'bg-sprout/15 text-sprout-deep'
                  }`}
                >
                  {inbound ? 'Received' : 'Sent'}
                </span>
                <span className="min-w-0 flex-1 truncate text-small text-ink-3">
                  {message.from_address ?? 'unknown'} → {message.to_address ?? 'unknown'}
                </span>
                <span className={meta}>{formatDateTime(message.created_at)}</span>
              </header>
              {message.body_text ? (
                <p className="mt-3 whitespace-pre-wrap text-body text-ink">{message.body_text}</p>
              ) : (
                <p className="mt-3 text-body italic text-ink-3">(no text body)</p>
              )}
              {files.length > 0 && (
                <ul className="mt-3 divide-y divide-line border-t border-line">
                  {files.map((file) => (
                    <li key={file.id} className="flex items-center gap-3 py-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-canvas text-[10px] font-bold tracking-wide text-sprout-deep">
                        {fileExtension(file.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <a
                          href={`/attachments/${file.id}?download=1`}
                          className="block truncate text-sm font-medium text-ink hover:text-sprout-deep"
                        >
                          {file.name}
                        </a>
                        <p className="text-xs text-ink-3">
                          {formatBytes(file.size_bytes)}
                          {file.mime_type ? ` · ${file.mime_type}` : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          )
        })}
      </div>

      {canReply ? (
        <ReplyForm threadId={thread.id} />
      ) : (
        <p className={`${card} mt-6 px-5 py-4 text-small text-ink-3`} role="note">
          Email sending isn&apos;t configured yet, so replies are disabled. Add RESEND_API_KEY and
          EMAIL_FROM to enable them.
        </p>
      )}
    </>
  )
}
