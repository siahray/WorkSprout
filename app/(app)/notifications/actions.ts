'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { text, type FormState } from '@/lib/validation'

// RLS scopes every write to auth.uid() = user_id, so no explicit owner check
// is needed — a forged id simply matches no row.
export async function markNotificationRead(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!id) return { error: 'That notification could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .is('read_at', null)

  if (error) return { error: 'Could not update the notification — please try again.' }

  // 'layout' refreshes the bell count in the shell, not just this page.
  revalidatePath('/', 'layout')
  return { ok: 'Marked as read.' }
}

export async function markAllNotificationsRead(): Promise<void> {
  const supabase = await createClient()
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null)

  revalidatePath('/', 'layout')
}

// Clicking an unread notification marks it read, then opens its destination.
export async function openNotification(formData: FormData): Promise<void> {
  const id = text(formData, 'id')
  const href = text(formData, 'href')
  if (id) {
    const supabase = await createClient()
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)
  }
  revalidatePath('/', 'layout')
  if (href && href.startsWith('/')) redirect(href)
}
