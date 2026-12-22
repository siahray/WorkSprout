import type { Job } from '@/lib/jobs/runner'
import { attachmentPathsForProjectIds, removeAttachmentObjects } from '@/lib/attachments-server'

const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_DAYS = 30

async function purgeProject(admin: Parameters<Job['handle']>[0]['admin'], id: string) {
  await removeAttachmentObjects(admin, await attachmentPathsForProjectIds(admin, [id]))
  const { error } = await admin.from('projects').delete().eq('id', id)
  if (error) throw new Error(`purge project ${id}: ${error.message}`)
}

async function purgeClient(admin: Parameters<Job['handle']>[0]['admin'], id: string) {
  const { data: projects } = await admin.from('projects').select('id').eq('client_id', id)
  const ids = (projects ?? []).map((p) => p.id as string)
  if (ids.length > 0) {
    await removeAttachmentObjects(admin, await attachmentPathsForProjectIds(admin, ids))
  }
  const { error } = await admin.from('clients').delete().eq('id', id)
  // Invoices block hard delete (FK restrict); keep the row deleted until resolved.
  if (error?.code === '23503') return
  if (error) throw new Error(`purge client ${id}: ${error.message}`)
}

// Hard-delete clients/projects that have been in Recently Deleted for 30 days.
// Storage objects are removed before rows so nothing is orphaned.
export const purgeDeletedJob: Job = {
  kind: 'purge.deleted',

  async findDue(admin) {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * DAY_MS).toISOString()
    const [{ data: clients, error: cErr }, { data: projects, error: pErr }] = await Promise.all([
      admin.from('clients').select('id, user_id').not('deleted_at', 'is', null).lt('deleted_at', cutoff),
      admin.from('projects').select('id, user_id').not('deleted_at', 'is', null).lt('deleted_at', cutoff),
    ])
    if (cErr) throw new Error(`load deleted clients: ${cErr.message}`)
    if (pErr) throw new Error(`load deleted projects: ${pErr.message}`)

    const items = []
    for (const row of (clients ?? []) as { id: string; user_id: string }[]) {
      items.push({ userId: row.user_id, periodKey: `client:${row.id}`, payload: { type: 'client', id: row.id } })
    }
    for (const row of (projects ?? []) as { id: string; user_id: string }[]) {
      items.push({ userId: row.user_id, periodKey: `project:${row.id}`, payload: { type: 'project', id: row.id } })
    }
    return items
  },

  async handle({ admin, item }) {
    const { type, id } = item.payload as { type: 'client' | 'project'; id: string }
    if (type === 'project') await purgeProject(admin, id)
    else await purgeClient(admin, id)
  },
}
