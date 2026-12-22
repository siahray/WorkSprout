import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { RecurringManager } from './recurring-manager'

export const metadata: Metadata = {
  title: 'Recurring Invoices · WorkSprout',
}

type RecurringRow = {
  id: string
  label: string
  client_id: string
  project_id: string | null
  cadence: string
  lines: { description: string; quantity: number; unit_rate: number }[]
  next_run_on: string
  status: string
  auto_send: boolean
}

export default async function RecurringPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const [{ data: templates }, { data: clients }, { data: projects }, { data: rates }] = await Promise.all([
    supabase
      .from('recurring_invoices')
      .select('id, label, client_id, project_id, cadence, lines, next_run_on, status, auto_send')
      .eq('user_id', userId)
      .order('next_run_on', { ascending: true }),
    supabase.from('clients').select('id, name, currency').is('deleted_at', null).is('archived_at', null).order('name'),
    supabase.from('projects').select('id, name, client_id').is('deleted_at', null),
    supabase
      .from('service_rates')
      .select('id, name, unit, unit_rate, currency, inclusions')
      .order('created_at', { ascending: true }),
  ])

  const clientById = new Map(
    (clients ?? []).map((c) => [c.id as string, { name: c.name as string, currency: c.currency as string | null }]),
  )

  return (
    <RecurringManager
      templates={((templates ?? []) as RecurringRow[]).map((t) => ({
        id: t.id,
        label: t.label,
        clientId: t.client_id,
        projectId: t.project_id,
        cadence: t.cadence,
        nextRunOn: t.next_run_on,
        lines: t.lines,
        status: t.status,
        autoSend: t.auto_send,
        clientName: clientById.get(t.client_id)?.name ?? '—',
        clientCurrency: clientById.get(t.client_id)?.currency ?? 'PHP',
      }))}
      clients={(clients ?? []).map((c) => ({
        id: c.id as string,
        name: c.name as string,
        currency: (c.currency as string | null) ?? null,
      }))}
      projects={(projects ?? []).map((p) => ({
        id: p.id as string,
        name: p.name as string,
        clientId: p.client_id as string,
      }))}
      rates={(rates ?? []) as { id: string; name: string; unit: string; unit_rate: number | string; currency: string | null; inclusions?: unknown }[]}
    />
  )
}
