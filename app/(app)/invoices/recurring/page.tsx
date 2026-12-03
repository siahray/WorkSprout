import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { RecurringManager } from './recurring-manager'
import { btnSecondary, focus } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Recurring invoices · WorkSprout',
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
}

export default async function RecurringPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const [{ data: templates }, { data: clients }, { data: projects }] = await Promise.all([
    supabase
      .from('recurring_invoices')
      .select('id, label, client_id, project_id, cadence, lines, next_run_on, status')
      .eq('user_id', userId)
      .order('next_run_on', { ascending: true }),
    supabase.from('clients').select('id, name').is('archived_at', null).order('name'),
    supabase.from('projects').select('id, name, client_id'),
  ])

  const clientNameById = new Map((clients ?? []).map((c) => [c.id as string, c.name as string]))

  return (
    <>
      <PageHeader
        title="Recurring invoices"
        description="Templates that draft an invoice on a schedule — weekly or monthly. Drafts only; you always review and send."
      >
        <Link href="/invoices" className={`${btnSecondary} ${focus}`}>
          Back to invoices
        </Link>
      </PageHeader>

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
          clientName: clientNameById.get(t.client_id) ?? '—',
        }))}
        clients={(clients ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))}
        projects={(projects ?? []).map((p) => ({
          id: p.id as string,
          name: p.name as string,
          clientId: p.client_id as string,
        }))}
      />
    </>
  )
}
