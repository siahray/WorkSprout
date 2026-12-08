import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { QuotationForm } from '../../quotation-form'
import { loadQuotationFormData } from '../../form-data'
import { updateQuotation } from '../../actions'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { isUuid } from '@/lib/validation'

export const metadata: Metadata = {
  title: 'Edit Quotation · WorkSprout',
}

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!claimsData?.claims || !userId) redirect('/login')

  const quote = await fetchQuotationSnapshot(supabase, id, userId)
  if (!quote) notFound()
  if (quote.status !== 'draft' && quote.status !== 'sent') redirect(`/quotations/${id}`)

  const { clients, projects, taxes, rates } = await loadQuotationFormData(supabase, userId)

  return (
    <>
      <PageHeader title={`Edit ${quote.number}`} description="Changes apply to the document and the client link." />
      <QuotationForm
        action={updateQuotation}
        clients={clients}
        projects={projects}
        rates={rates}
        taxes={taxes}
        initial={{
          id: quote.id,
          clientId: quote.clientId ?? '',
          projectId: quote.projectId ?? null,
          issueDate: quote.issueDate,
          validUntil: quote.validUntil,
          currency: quote.currency,
          notes: quote.notes,
          terms: quote.terms,
          items: quote.items.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unit_rate: i.unit_rate,
            inclusions: i.inclusions,
          })),
          taxes: quote.taxes,
        }}
      />
    </>
  )
}
