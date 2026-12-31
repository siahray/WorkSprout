import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { formatDate } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { SettingsSubpage } from '../settings-shell'
import { WebhooksCard, type WebhookDeliveryRow, type WebhookEndpointRow } from '../webhooks'
import { featureAllowed, resolvePlan } from '@/lib/plans'
import { UpgradePrompt } from '@/components/upgrade-prompt'

export const metadata: Metadata = {
  title: 'Webhooks · WorkSprout',
}

export default async function WebhooksSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const plan = await resolvePlan(supabase, userId)
  if (!featureAllowed(plan, 'webhooks')) {
    return <UpgradePrompt feature="webhooks" title="Webhooks" plan={plan} />
  }

  const [{ data: endpointRows }, { data: deliveryRows }] = await Promise.all([
    supabase
      .from('webhook_endpoints')
      .select('id, url, events, active, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('webhook_deliveries')
      .select('id, status, attempts, last_error, created_at, endpoint:webhook_endpoints(url), event:events(type)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(15),
  ])

  const endpoints: WebhookEndpointRow[] = (endpointRows ?? []).map((row) => ({
    id: row.id as string,
    url: row.url as string,
    events: (row.events as string[] | null) ?? [],
    active: row.active as boolean,
    createdAt: formatDate(row.created_at as string),
  }))

  const deliveries: WebhookDeliveryRow[] = (deliveryRows ?? []).map((row) => {
    const endpoint = Array.isArray(row.endpoint) ? row.endpoint[0] : row.endpoint
    const event = Array.isArray(row.event) ? row.event[0] : row.event
    return {
      id: row.id as string,
      eventType: (event as { type?: string } | null)?.type ?? null,
      status: row.status as string,
      attempts: row.attempts as number,
      lastError: (row.last_error as string | null) ?? null,
      createdAt: formatDate(row.created_at as string),
      endpointUrl: (endpoint as { url?: string } | null)?.url ?? '—',
    }
  })

  return (
    <SettingsSubpage
      group="Automation"
      title="Webhooks"
      description="Push selected activity updates to your own HTTPS endpoints."
    >
      <div className={`${card} p-6`}>
        <WebhooksCard endpoints={endpoints} deliveries={deliveries} />
      </div>
    </SettingsSubpage>
  )
}
