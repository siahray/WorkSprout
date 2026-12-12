import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { PaymentMethodsManager } from './payment-methods-manager'
import type { PaymentMethodDefaults } from './payment-method-form'
import { decryptField } from '@/lib/field-crypto'

export const metadata: Metadata = {
  title: 'Payment Methods · WorkSprout',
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
        back={<BackLink href="/invoices" label="Invoices" />}
        eyebrow="Invoices"
        title="Payment Methods"
        description="QR codes clients scan to pay you directly — add as many as you like."
      >
      </PageHeader>
      <PaymentMethodsManager methods={methods} />
    </div>
  )
}
