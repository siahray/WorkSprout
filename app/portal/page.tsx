import type { Metadata } from 'next'
import { PortalForm } from './portal-form'

export const metadata: Metadata = {
  title: 'Client portal · WorkSprout',
  robots: { index: false, follow: false },
}

export default function ClientPortalPage() {
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10 sm:py-16">
      <PortalForm />
    </main>
  )
}
