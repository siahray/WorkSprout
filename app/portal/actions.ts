'use server'

import { createClient } from '@/lib/supabase/server'
import { normalizePortalCode, snapshotFromPortalPayload, type PortalSnapshot } from '@/lib/client-portal'

export type PortalLookupState = { error?: string; data?: PortalSnapshot }

export async function lookupPortalCode(_prev: PortalLookupState, formData: FormData): Promise<PortalLookupState> {
  const code = normalizePortalCode(String(formData.get('code') ?? ''))
  if (code.length !== 9) return { error: 'Enter the code exactly as given to you.' }

  const supabase = await createClient()
  const { data } = await supabase.rpc('client_portal_lookup', { p_code: code })
  const snapshot = snapshotFromPortalPayload(data)
  if (!snapshot) return { error: 'That code was not recognized. Check it and try again.' }

  return { data: snapshot }
}
