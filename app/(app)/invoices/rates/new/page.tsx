import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { homeCurrency } from '@/lib/fx'
import { btnSecondary, focus } from '@/lib/ui'
import { createServiceRate } from '../actions'
import { RateForm } from '../rate-form'

export const metadata: Metadata = {
  title: 'Add Rate · WorkSprout',
}

export default async function NewRatePage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const home = await homeCurrency(supabase, userId)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Invoicing"
        title="Add a rate"
        description="Save a service you bill repeatedly so invoices fill in with one click."
      >
        <Link href="/invoices/rates" className={`${btnSecondary} ${focus}`}>
          Rate card
        </Link>
      </PageHeader>
      <RateForm action={createServiceRate} defaultCurrency={home} submitLabel="Add rate" />
    </div>
  )
}
