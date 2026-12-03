// Call completed → follow-up to-do. The todo insert and the call's
// follow_up_todo_id marker happen inside the call_followup RPC — one
// transaction, idempotent by the marker itself, so a retried run cannot
// create a second to-do.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'

export const callFollowupJob: Job = {
  kind: 'call.followup',

  async findDue(admin) {
    const { data, error } = await admin
      .from('calls')
      .select('id, user_id, title')
      .eq('status', 'completed')
      .is('follow_up_todo_id', null)

    if (error) throw new Error(`load completed calls: ${error.message}`)

    return ((data ?? []) as { id: string; user_id: string; title: string }[]).map((call) => ({
      userId: call.user_id,
      periodKey: call.id,
      payload: { callId: call.id, title: call.title },
    }))
  },

  async handle({ admin, item }) {
    const callId = (item.payload as { callId: string }).callId
    const title = (item.payload as { title: string }).title

    const { error } = await admin.rpc('call_followup', { p_call_id: callId })
    if (error) throw new Error(`call_followup: ${error.message}`)

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'call.followup',
      title: `Follow-up to-do added: ${title}`,
      body: 'A completed call got a follow-up to-do on your Focus list.',
      href: '/focus',
      dedupeKey: `call.followup:${callId}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
