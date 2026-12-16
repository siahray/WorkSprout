import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import {
  normalizePortalCode,
  snapshotFromPortalPayload,
  PORTAL_COOKIE,
  type PortalSnapshot,
} from '@/lib/client-portal'
import { PortalForm } from './portal-form'

export const metadata: Metadata = {
  title: 'Client Portal · WorkSprout',
  robots: { index: false, follow: false },
}

export default async function ClientPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>
}) {
  const store = await cookies()
  const { code: rawCode } = await searchParams
  // ?code= deep link (e.g. from an invoice email) — looked up here so the
  // portal renders without a client round-trip; PortalForm only remembers the
  // verified code in the cookie once mounted.
  const autoCode = normalizePortalCode(rawCode ?? '')
  const code = normalizePortalCode(store.get(PORTAL_COOKIE)?.value ?? '')
  const useAuto = !code && autoCode.length === 9

  const lookupCode = code.length === 9 ? code : useAuto ? autoCode : null
  let snapshot: PortalSnapshot | null = null
  if (lookupCode) {
    const supabase = await createClient()
    const { data } = await supabase.rpc('client_portal_lookup', { p_code: lookupCode })
    snapshot = snapshotFromPortalPayload(data)
  }

  return (
    <Suspense fallback={null}>
      <PortalForm
        initialSnapshot={snapshot}
        rememberCode={useAuto && snapshot ? autoCode : undefined}
        initialError={useAuto && !snapshot ? 'That code was not recognized. Check it and try again.' : undefined}
        initialCode={useAuto ? autoCode : undefined}
      />
    </Suspense>
  )
}
