'use server'

import { cookies, headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { clientKey } from '@/lib/abuse-limit'
import { allowShared } from '@/lib/shared-rate-limit'
import {
  normalizePortalCode,
  snapshotFromPortalPayload,
  PORTAL_COOKIE,
  PORTAL_COOKIE_MAX_AGE,
  type PortalSnapshot,
} from '@/lib/client-portal'

export type PortalLookupState = { error?: string; data?: PortalSnapshot }

async function lookupByCode(code: string): Promise<PortalSnapshot | null> {
  const supabase = await createClient()
  const { data } = await supabase.rpc('client_portal_lookup', { p_code: code })
  return snapshotFromPortalPayload(data)
}

async function setPortalCookie(code: string) {
  const store = await cookies()
  store.set(PORTAL_COOKIE, code, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/portal',
    maxAge: PORTAL_COOKIE_MAX_AGE,
  })
}

export async function lookupPortalCode(_prev: PortalLookupState, formData: FormData): Promise<PortalLookupState> {
  if (!(await allowShared(`portal:${clientKey(await headers())}`, 30, 10 * 60_000))) {
    return { error: 'Too many attempts — wait a few minutes and try again.' }
  }

  const code = normalizePortalCode(String(formData.get('code') ?? ''))
  if (code.length !== 9) return { error: 'Enter the code exactly as given to you.' }

  const snapshot = await lookupByCode(code)
  if (!snapshot) return { error: 'That code was not recognized. Check it and try again.' }

  await setPortalCookie(code)

  return { data: snapshot }
}

// ?code= deep links are looked up server-side in page.tsx; this only persists
// the verified code so a reload reopens the same portal.
export async function rememberPortalCode(code: string): Promise<void> {
  const normalized = normalizePortalCode(code)
  if (normalized.length !== 9) return
  await setPortalCookie(normalized)
}

export type RevisionCommentState = { error?: string; ok?: string }

export async function submitRevisionComment(
  _prev: RevisionCommentState,
  formData: FormData,
): Promise<RevisionCommentState> {
  if (!(await allowShared(`portal-comment:${clientKey(await headers())}`, 30, 10 * 60_000))) {
    return { error: 'Too many attempts — wait a few minutes and try again.' }
  }

  const store = await cookies()
  const code = normalizePortalCode(store.get(PORTAL_COOKIE)?.value ?? '')
  if (code.length !== 9) return { error: 'Enter your portal code again to continue.' }

  const projectId = String(formData.get('project_id') ?? '')
  const revisionId = String(formData.get('revision_id') ?? '')
  const body = String(formData.get('body') ?? '').trim()
  if (!projectId || !revisionId) return { error: 'That revision round could not be found.' }
  if (!body) return { error: 'Write what needs to be revised.' }
  if (body.length > 2000) return { error: 'Keep your note under 2000 characters.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('client_portal_add_revision_comment', {
    p_code: code,
    p_project_id: projectId,
    p_revision_id: revisionId,
    p_body: body,
  })
  if (error) return { error: 'Could not send your note — please try again.' }

  const result = data as { ok?: boolean; error?: string } | null
  if (!result?.ok) return { error: result?.error ?? 'Could not send your note — please try again.' }
  return { ok: 'Revision note sent.' }
}

export async function refreshPortalSnapshot(): Promise<PortalSnapshot | null> {
  const store = await cookies()
  const code = normalizePortalCode(store.get(PORTAL_COOKIE)?.value ?? '')
  if (code.length !== 9) return null
  return lookupByCode(code)
}

/** "Use another code" — forget the remembered code so the form comes back. */
export async function forgetPortalCode(): Promise<void> {
  const store = await cookies()
  store.delete({ name: PORTAL_COOKIE, path: '/portal' })
}
