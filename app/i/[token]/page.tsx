import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { InvoiceDocument } from '@/components/invoice-document'
import { PrintButton } from '@/components/ui/print-button'
import { BackButton } from '@/components/ui/back-button'
import { Logo } from '@/components/logo'
import { snapshotFromPublic } from '@/lib/invoice'
import { isUuid } from '@/lib/validation'
import { btnPrimary, focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Invoice · WorkSprout',
  robots: { index: false, follow: false },
}

// Read-only invoice, reachable by anyone holding the (unguessable) share token.
export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isUuid(token)) notFound()

  const supabase = await createClient()
  const { data } = await supabase.rpc('invoice_public', { p_token: token })
  const invoice = snapshotFromPublic(data)
  if (!invoice) notFound()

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

      <p className="mt-6 text-center text-xs text-ink-3">
        This invoice was shared by {invoice.business.name}. Powered by WorkSprout.
      </p>
    </main>
  )
}
