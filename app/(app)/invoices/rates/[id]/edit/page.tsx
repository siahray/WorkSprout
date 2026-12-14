import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { homeCurrency } from '@/lib/fx'
import { isUuid } from '@/lib/validation'
import { updateServiceRate } from '../../actions'
import { RateForm, type RateDefaults } from '../../rate-form'

export const metadata: Metadata = {
  title: 'Edit Rate · WorkSprout',
}

export default async function EditRatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const [{ data: rate }, home] = await Promise.all([
    supabase
      .from('service_rates')
      .select('id, name, unit, unit_rate, currency, inclusions, revisions_included, extra_revision_rate')
      .eq('id', id)
      .maybeSingle(),
    homeCurrency(supabase, userId),
  ])
  if (!rate) notFound()

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={<BackLink href="/invoices/rates" label="Rate Card" />}
        eyebrow="Invoicing"
        title="Edit Rate"
        description="Update this rate card entry — invoices already sent keep their original amounts."
      >
      </PageHeader>
      <RateForm
        action={updateServiceRate}
        defaults={rate as RateDefaults}
        defaultCurrency={home}
        submitLabel="Save Changes"
      />
    </div>
  )
}
