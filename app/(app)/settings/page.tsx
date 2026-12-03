import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { formatDate } from '@/lib/format'
import { SettingsForm } from './settings-form'
import { PasswordForm } from './password-form'
import { ApiKeysCard, type ApiKeyRow } from './api-keys'
import { WebhooksCard, type WebhookDeliveryRow, type WebhookEndpointRow } from './webhooks'
import { FeedbackForm } from '../feedback/feedback-form'
import { CalendarCard } from './calendar-card'
import { EmailForm } from './email-form'
import { DangerZone } from './danger-zone'
import { siteUrl } from '@/lib/site'
import { card, eyebrow } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Settings · WorkSprout',
}

export default async function SettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, business_name, business_address, business_phone, taxes, calendar_token')
    .eq('id', userId)
    .maybeSingle()

  // Only active keys are listed; revoked ones are kept in the table as an audit
  // trail but have nothing left to act on.
  const { data: keyRows } = await supabase
    .from('api_keys')
    .select('id, name, prefix, created_at, last_used_at')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })

  const keys: ApiKeyRow[] = (keyRows ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    prefix: row.prefix as string,
    createdAt: formatDate(row.created_at as string),
    lastUsedAt: row.last_used_at ? formatDate(row.last_used_at as string) : null,
  }))

  const { data: endpointRows } = await supabase
    .from('webhook_endpoints')
    .select('id, url, events, active, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  const endpoints: WebhookEndpointRow[] = (endpointRows ?? []).map((row) => ({
    id: row.id as string,
    url: row.url as string,
    events: (row.events as string[] | null) ?? [],
    active: row.active as boolean,
    createdAt: formatDate(row.created_at as string),
  }))

  const { data: deliveryRows } = await supabase
    .from('webhook_deliveries')
    .select('id, status, attempts, last_error, created_at, endpoint:webhook_endpoints(url), event:events(type)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(15)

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

  const calendarToken = (profile?.calendar_token as string | null) ?? null
  const base = await siteUrl()
  const feedUrl = calendarToken && base ? `${base}/api/calendar/${calendarToken}.ics` : null

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Settings" description="Business details and taxes used on your invoices.">
        <span className={`${card} px-3 py-1.5 text-sm text-ink-2`}>{claimsData?.claims?.email}</span>
      </PageHeader>
      <div className="space-y-10">
        <section className="space-y-4">
          <h2 className={eyebrow}>Business</h2>
          <SettingsForm defaults={profile ?? {}} />
        </section>

        <section className="space-y-4">
          <h2 className={eyebrow}>Account</h2>
          <div className="space-y-10">
            <div className={`${card} space-y-5 p-6`}>
              <div>
                <h3 className="text-lg font-bold tracking-tight">Email</h3>
                <p className="mt-1 text-sm text-ink-2">
                  Change the address you sign in with. A confirmation link goes to the new inbox.
                </p>
              </div>
              <EmailForm currentEmail={(claimsData?.claims?.email as string) ?? ''} />
            </div>
            <div className={`${card} space-y-5 p-6`}>
              <div>
                <h3 className="text-lg font-bold tracking-tight">Password</h3>
                <p className="mt-1 text-sm text-ink-2">Change the password you use to sign in.</p>
              </div>
              <PasswordForm />
            </div>
            <div className={`${card} space-y-5 p-6 border-danger/25`}>
              <div>
                <h3 className="text-lg font-bold tracking-tight text-danger">Danger zone</h3>
                <p className="mt-1 text-sm text-ink-2">
                  Permanently delete your account and everything in it.
                </p>
              </div>
              <DangerZone />
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className={eyebrow}>Automation</h2>
          <div className="space-y-10">
            <ApiKeysCard keys={keys} />
            <WebhooksCard endpoints={endpoints} deliveries={deliveries} />
            <CalendarCard feedUrl={feedUrl} />
          </div>
        </section>

        <section className="space-y-4">
          <h2 className={eyebrow}>Support</h2>
          <div className={`${card} space-y-5 p-6`}>
            <div>
              <h3 className="text-lg font-bold tracking-tight">Send feedback</h3>
              <p className="mt-1 text-sm text-ink-2">
                Found a bug or have an idea? We read every message during the beta.
              </p>
            </div>
            <FeedbackForm page="/settings" />
          </div>
        </section>
      </div>
    </div>
  )
}
