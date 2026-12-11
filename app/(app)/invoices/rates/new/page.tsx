import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { homeCurrency } from '@/lib/fx'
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
        back={<BackLink href="/invoices/rates" label="Rate Card" />}
        eyebrow="Invoicing"
        title="Add a rate"
        description="Save a service you bill repeatedly so invoices fill in with one click."
      >
      </PageHeader>
      <RateForm action={createServiceRate} defaultCurrency={home} submitLabel="Add rate" />
    </div>
  )
}
