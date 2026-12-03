// In-app notifications: the bell feed. Written server-side only — by the
// payment-claim trigger in Postgres and by the cron jobs in lib/jobs — and
// read through RLS like everything else the user owns.
//
// `dedupeKey` is what makes a retried cron run safe: the unique index on
// (user_id, kind, dedupe_key) turns a second insert into a no-op, reported
// here as `inserted: false` so the caller can skip side effects (like email)
// that must not happen twice.

import type { SupabaseClient } from '@supabase/supabase-js'

export type NotificationInput = {
  userId: string
  kind: string
  title: string
  body?: string | null
  href?: string | null
  dedupeKey?: string | null
}

export type NotificationResult =
  | { ok: true; id: string | null; inserted: boolean }
  | { ok: false; error: string }

export async function createNotification(
  db: SupabaseClient,
  input: NotificationInput,
): Promise<NotificationResult> {
  const { data, error } = await db
    .from('notifications')
    .insert({
      user_id: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      dedupe_key: input.dedupeKey ?? null,
    })
    .select('id')
    .single()

  if (error) {
    if (error.code === '23505') return { ok: true, id: null, inserted: false }
    return { ok: false, error: error.message }
  }
  return { ok: true, id: (data?.id as string | undefined) ?? null, inserted: true }
}
