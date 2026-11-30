import type { Metadata } from 'next'
import { PortalForm } from './portal-form'

export const metadata: Metadata = {
  title: 'Client portal · WorkSprout',
  robots: { index: false, follow: false },
}

export default function ClientPortalPage() {
  return <PortalForm />
}
