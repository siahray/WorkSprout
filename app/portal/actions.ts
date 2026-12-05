'use server'

import { cookies, headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { allow, clientKey } from '@/lib/abuse-limit'
import {
  normalizePortalCode,
  snapshotFromPortalPayload,
  PORTAL_COOKIE,
  PORTAL_COOKIE_MAX_AGE,
  type PortalSnapshot,
} from '@/lib/client-portal'

export type PortalLookupState = { error?: string; data?: PortalSnapshot }

export async function lookupPortalCode(_prev: PortalLookupState, formData: FormData): Promise<PortalLookupState> {
  if (!allow(`portal:${clientKey(await headers())}`, 30, 10 * 60_000)) {
    return { error: 'Too many attempts — wait a few minutes and try again.' }
  }

  const code = normalizePortalCode(String(formData.get('code') ?? ''))
  if (code.length !== 9) return { error: 'Enter the code exactly as given to you.' }

  const supabase = await createClient()
  const { data } = await supabase.rpc('client_portal_lookup', { p_code: code })
  const snapshot = snapshotFromPortalPayload(data)
  if (!snapshot) return { error: 'That code was not recognized. Check it and try again.' }

  const store = await cookies()
  store.set(PORTAL_COOKIE, code, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/portal',
    maxAge: PORTAL_COOKIE_MAX_AGE,
  })

  return { data: snapshot }
}

/** "Use another code" — forget the remembered code so the form comes back. */
export async function forgetPortalCode(): Promise<void> {
  const store = await cookies()
  store.delete({ name: PORTAL_COOKIE, path: '/portal' })
}
