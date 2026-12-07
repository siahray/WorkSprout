import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient as createSupabaseClient } from '@/lib/supabase/server'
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
  return <ClientForm action={createClient} defaultCurrency={home} submitLabel="Add Client" />
}
