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

export default async function ClientPortalPage() {
  const store = await cookies()
  const code = normalizePortalCode(store.get(PORTAL_COOKIE)?.value ?? '')

  let snapshot: PortalSnapshot | null = null
  if (code.length === 9) {
    const supabase = await createClient()
    const { data } = await supabase.rpc('client_portal_lookup', { p_code: code })
    snapshot = snapshotFromPortalPayload(data)
  }

  return (
    <Suspense fallback={null}>
      <PortalForm initialSnapshot={snapshot} />
    </Suspense>
  )
}
