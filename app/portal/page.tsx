import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PortalForm } from './portal-form'

export const metadata: Metadata = {
  title: 'Client portal · WorkSprout',
  robots: { index: false, follow: false },
}

export default function ClientPortalPage() {
  return (
    <Suspense fallback={null}>
      <PortalForm />
    </Suspense>
  )
}
