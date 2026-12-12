import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { DiscardBackLink } from '@/components/ui/discard-changes'
import { EmptyState } from '@/components/ui/empty-state'
import { QuotationForm } from '../quotation-form'
import { loadQuotationFormData } from '../form-data'
import { createQuotation } from '../actions'
import { isUuid } from '@/lib/validation'

export const metadata: Metadata = {
  title: 'New Quotation · WorkSprout',
}

export default async function NewQuotationPage({
  searchParams,
}: {
  searchParams: Promise<{ client_id?: string; project_id?: string }>
}) {
  const { client_id, project_id } = await searchParams
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) redirect('/login')

  const preselect = typeof client_id === 'string' && isUuid(client_id) ? client_id : null
  const { clients, projects, taxes, rates } = await loadQuotationFormData(
    supabase,
    claimsData.claims.sub,
    preselect,
  )

  if (clients.length === 0) {
    return (
      <>
        <PageHeader
          back={<DiscardBackLink href="/quotations" label="Quotations" />}
          title="New Quotation"
          description="Propose work and pricing to a client before you start."
        />
        <EmptyState
          title="Add a client first"
          description="Quotations are addressed to a client. Create one, then come back to send a proposal."
          actionHref="/clients/new"
          actionLabel="Add a client"
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        back={<DiscardBackLink href="/quotations" label="Quotations" />}
        title="New Quotation"
        description="Line items, validity window, and terms — then share the link."
      />
      <QuotationForm
        action={createQuotation}
        clients={clients}
        projects={projects}
        rates={rates}
        taxes={taxes}
        initialClientId={preselect ?? undefined}
        initialProjectId={typeof project_id === 'string' && isUuid(project_id) ? project_id : undefined}
      />
    </>
  )
}
