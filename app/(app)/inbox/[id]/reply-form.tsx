'use client'

import { useActionState } from 'react'
import { SubmitButton } from '@/components/ui/submit-button'
import { sendInboxReply } from '../actions'
import { alertError, btnPrimary, card, input, label } from '@/lib/ui'

export function ReplyForm({ threadId }: { threadId: string }) {
  const [state, formAction] = useActionState(sendInboxReply, {})

  return (
    <form action={formAction} className={`${card} mt-6 px-5 py-4`}>
      <input type="hidden" name="thread_id" value={threadId} />
      <label htmlFor="reply-body" className={label}>
        Reply
      </label>
      <textarea
        id="reply-body"
        name="body"
        rows={6}
        required
        className={`${input} mt-1 resize-y`}
        placeholder="Write your reply…"
      />
      <div className="mt-3 flex items-center gap-3">
        <SubmitButton pendingText="Sending…" className={`${btnPrimary} px-4 py-2! text-sm`}>
          Send reply
        </SubmitButton>
        {state.ok && (
          <span role="status" className="text-small font-medium text-sprout-deep">
            {state.ok}
          </span>
        )}
        {state.error && (
          <span role="alert" className={`${alertError} text-small`}>
            {state.error}
          </span>
        )}
      </div>
    </form>
  )
}
