import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { InvoiceDocument } from '@/components/invoice-document'
import { PrintButton } from '@/components/ui/print-button'
import { BackButton } from '@/components/ui/back-button'
import { Logo } from '@/components/logo'
import { PayForm } from './pay-form'
import { snapshotFromPublic } from '@/lib/invoice'
import { money } from '@/lib/format'
import { isPaymentMethodCategory, type PaymentMethod } from '@/lib/payment-methods'
import { decryptField } from '@/lib/field-crypto'
import { isUuid } from '@/lib/validation'
import { btnPrimary, focus } from '@/lib/ui'

type PaymentMethodRow = {
  id: string
  category: string
  label: string
  account_name: string
  account_number: string
}

export const metadata: Metadata = {
  title: 'Invoice · WorkSprout',
  robots: { index: false, follow: false },
}

// Read-only invoice, reachable by anyone holding the (unguessable) share token.
export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isUuid(token)) notFound()

  const supabase = await createClient()
  const [{ data }, { data: methodRows }] = await Promise.all([
    supabase.rpc('invoice_public', { p_token: token }),
    supabase.rpc('invoice_payment_methods', { p_token: token }),
  ])
  const invoice = snapshotFromPublic(data)
  if (!invoice) notFound()

  const methods: PaymentMethod[] = ((methodRows ?? []) as PaymentMethodRow[])
    .filter((m) => isPaymentMethodCategory(m.category))
    .map((m) => ({
      id: m.id,
      category: m.category as PaymentMethod['category'],
      label: m.label,
      accountName: m.account_name,
      accountNumber: decryptField(m.account_number) ?? '',
    }))
  const claim = invoice.claim ?? null
  // A pending claim is already in the owner's queue; showing the form again
  // invites a second transfer and a second claim for the same money.
  const canPay =
    methods.length > 0 &&
    invoice.balance > 0 &&
    invoice.baseStatus !== 'void' &&
    claim?.status !== 'pending'

  return (
    <main className="mx-auto w-full min-h-screen max-w-6xl px-4 py-10 sm:py-16">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Logo size={28} />
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <BackButton />
          <a href={`/i/${token}/pdf`} className={`${btnPrimary} ${focus}`}>
            Download PDF
          </a>
          <PrintButton label="Print" />
        </div>
      </header>

      <InvoiceDocument invoice={invoice} />

      {claim && claim.status !== 'rejected' && (
        <div
          className={`mt-6 rounded-panel border border-line p-4 text-sm print:hidden ${
            claim.status === 'confirmed' ? 'bg-sprout-wash text-sprout-deep' : 'bg-mango-wash text-mango-deep'
          }`}
        >
          <p className="font-semibold">
            {claim.status === 'confirmed' ? 'Payment confirmed' : 'Payment submitted — awaiting confirmation'}
          </p>
          <p className="mt-1">
            {claim.status === 'confirmed'
              ? `${money(claim.amount, claim.currency ?? invoice.currency)} was received and recorded on this invoice.`
              : `We received your ${money(claim.amount, claim.currency ?? invoice.currency)} payment details and will confirm them shortly.`}
          </p>
        </div>
      )}

      {claim?.status === 'rejected' && (
        <div className="mt-6 rounded-panel border border-line bg-danger-wash p-4 text-sm text-danger print:hidden">
          <p className="font-semibold">We couldn&rsquo;t verify that payment</p>
          <p className="mt-1">
            Please check the reference and screenshot, or contact {invoice.business.name} before paying again.
          </p>
        </div>
      )}

      {canPay && (
        <div className="mt-6 print:hidden">
          <PayForm token={token} methods={methods} defaultAmount={invoice.balance} invoiceCurrency={invoice.currency} />
        </div>
      )}

      <p className="mt-6 text-center text-xs text-ink-3">
        This invoice was shared by {invoice.business.name}. Powered by WorkSprout.
      </p>
    </main>
  )
}
