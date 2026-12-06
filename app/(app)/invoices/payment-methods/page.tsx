import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { PaymentMethodsManager } from './payment-methods-manager'
import type { PaymentMethodDefaults } from './payment-method-form'
import { decryptField } from '@/lib/field-crypto'
import { btnSecondary, focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Payment methods · WorkSprout',
}

export default async function PaymentMethodsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: methodRows } = await supabase
    .from('payment_methods')
    .select('id, category, label, account_name, account_number')
    .eq('user_id', userId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })

  const methods: PaymentMethodDefaults[] = (methodRows ?? []).map((row) => ({
    id: row.id as string,
    category: row.category as string,
    label: row.label as string,
    accountName: row.account_name as string,
    accountNumber: decryptField(row.account_number as string) ?? '',
  }))

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Invoices"
        title="Payment methods"
        description="QR codes clients scan to pay you directly — add as many as you like."
      >
        <Link
          href="/invoices"
          className={`group shrink-0 ${btnSecondary} px-3.5! py-2! text-sm ${focus}`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-ink-3 transition-transform group-hover:-translate-x-0.5 group-hover:text-ink"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          Invoices
        </Link>
      </PageHeader>
      <PaymentMethodsManager methods={methods} />
    </div>
  )
}
