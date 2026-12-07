'use client'

import Link from 'next/link'
import { useTransition } from 'react'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { callJoinUrl, callManilaDate, type CallListItem, type CallStatus } from '@/lib/call'
import { formatDate } from '@/lib/format'
import { btnSecondary, focus } from '@/lib/ui'
import { deleteCall, sendCallInvite, setCallStatus } from './actions'
import { EditCallDialog } from './edit-call-dialog'

function timeLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' })
}

const STATUS_TONE: Record<CallStatus, string> = {
  scheduled: 'border-mango/50 bg-mango-wash text-mango-deep',
  completed: 'border-sprout/40 bg-sprout-wash text-sprout-deep',
  cancelled: 'border-line bg-canvas text-ink-3',
}

function CallStatusSelect({ id, status }: { id: string; status: CallStatus }) {
  const [pending, startTransition] = useTransition()

  return (
    <select
      aria-label="Call status"
      value={status}
      disabled={pending}
      onChange={(event) =>
        startTransition(async () => {
          await setCallStatus(id, event.target.value)
        })
      }
      className={`w-[122px] rounded-control border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${STATUS_TONE[status]} ${focus}`}
    >
      <option value="scheduled">Scheduled</option>
      <option value="completed">Completed</option>
      <option value="cancelled">Cancelled</option>
    </select>
  )
}

export function CallItem({
  call,
  clients,
  showDate = false,
}: {
  call: CallListItem
  clients: { id: string; name: string }[]
  showDate?: boolean
}) {
  const join = callJoinUrl(call.location)
  const cancelled = call.status === 'cancelled'
  const day = showDate ? callManilaDate(call.scheduledAt) : ''

  return (
    <li className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-canvas/60 sm:flex-row sm:items-start">
      <div className="shrink-0">
        <span
          className={`inline-flex items-center rounded-control px-2.5 py-1 text-xs font-semibold tabular-nums ${
            cancelled
              ? 'bg-canvas text-ink-3'
              : call.status === 'completed'
                ? 'bg-sprout-wash text-sprout-deep'
                : 'bg-mango-wash text-mango-deep'
          }`}
        >
          {showDate && day ? `${formatDate(day)} · ` : ''}
          {timeLabel(call.scheduledAt)}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={`text-sm font-semibold ${cancelled ? 'text-ink-3 line-through' : 'text-ink'}`}>
            {call.title}
          </p>
          {call.invitedAt && (
            <span className="rounded-full bg-sprout-wash px-2 py-0.5 text-meta font-semibold text-sprout-deep">
              Invited
            </span>
          )}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-3">
          <span>{call.durationMinutes} min</span>
          {call.clientName && (
            <>
              <span aria-hidden="true">·</span>
              {call.clientId ? (
                <Link
                  href={`/clients/${call.clientId}`}
                  className="font-medium text-ink-2 underline-offset-2 transition-colors hover:text-sprout-deep hover:underline"
                >
                  {call.clientName}
                </Link>
              ) : (
                <span className="font-medium text-ink-2">{call.clientName}</span>
              )}
            </>
          )}
          {join ? (
            <>
              <span aria-hidden="true">·</span>
              <a
                href={join}
                target="_blank"
                rel="noopener noreferrer"
                title={join}
                className={`inline-flex items-center gap-1 font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}
              >
                <span>Join call</span>
                <span aria-hidden="true">↗</span>
              </a>
            </>
          ) : (
            call.location && (
              <>
                <span aria-hidden="true">·</span>
                <span>{call.location}</span>
              </>
            )
          )}
        </p>
        {call.notes && <p className="mt-1.5 line-clamp-2 text-xs text-ink-2">{call.notes}</p>}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {call.clientEmail && (
          <ConfirmAction
            action={sendCallInvite}
            id={call.id}
            title="Send invite?"
            message={`Email the invite for “${call.title}” to ${call.clientEmail}? They get a calendar link — it can't be unsent.`}
            pendingText="Sending…"
            className={`${btnSecondary} px-2.5! py-1.5! text-xs`}
            okClassName="text-xs font-medium text-sprout-deep"
          >
            Send invite
          </ConfirmAction>
        )}
        <EditCallDialog call={call} clients={clients} />
        <CallStatusSelect id={call.id} status={call.status} />
        <ConfirmAction
          action={deleteCall}
          id={call.id}
          confirmLabel="Delete"
          message="Delete this call? It's removed from your calendar and upcoming calls — this can't be undone."
          className="rounded-control p-2 text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger"
        >
          <span className="sr-only">Delete</span>
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          </svg>
        </ConfirmAction>
      </div>
    </li>
  )
}
