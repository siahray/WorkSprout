import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient as createSupabaseClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { DiscardBackLink } from '@/components/ui/discard-changes'
import { homeCurrency } from '@/lib/fx'
import { ClientForm } from '../client-form'
import { createClient } from '../actions'

export const metadata: Metadata = {
  title: 'New Client · WorkSprout',
}

export default async function NewClientPage() {
  const supabase = await createSupabaseClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const home = await homeCurrency(supabase, userId)
  return (
    <>
      <PageHeader
        back={<DiscardBackLink href="/clients" label="Clients" />}
        title="Add Client"
        description="Their details, currency, and anything worth remembering."
      />
      <ClientForm action={createClient} defaultCurrency={home} submitLabel="Add Client" />
    </>
  )
}
