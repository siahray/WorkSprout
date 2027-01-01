import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { PageHeader } from '@/components/ui/page-header'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { CADENCE_LABELS } from '@/lib/automations/cadence'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { SettingsDirectory, type SettingGroup } from './settings-directory'

export const metadata: Metadata = {
  title: 'Settings · WorkSprout',
}

export default async function SettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const email = (claimsData?.claims?.email as string | undefined) ?? ''

  const [profileRes, keysRes, webhooksRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('business_name, full_name, calendar_token, automation_prefs')
      .eq('id', userId)
      .maybeSingle(),
    supabase
      .from('api_keys')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('revoked_at', null),
    supabase
      .from('webhook_endpoints')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
  ])

  const profile = profileRes.data
  const businessLabel =
    (profile?.business_name as string | null)?.trim() ||
    (profile?.full_name as string | null)?.trim() ||
    'Not set'
  const keyCount = keysRes.count ?? 0
  const webhookCount = webhooksRes.count ?? 0
  const calendarEnabled = Boolean(profile?.calendar_token)
  const cadence = parseAutomationPrefs(profile?.automation_prefs).invoiceCadence

  const groups: SettingGroup[] = [
    {
      heading: 'Business',
      items: [
        {
          href: '/settings/business',
          title: 'Business & Invoice Defaults',
          description: 'Business name, contact info, address, charges, and optional late fees.',
          meta: businessLabel,
          keywords: ['name', 'phone', 'address', 'charges', 'tax', 'taxes', 'vat', 'late fee', 'overdue', 'invoice', 'profile'],
          icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1m4 0h1m-6 4h1m4 0h1m-4 8v-4h2v4',
        },
      ],
    },
    {
      heading: 'Account',
      items: [
        {
          href: '/settings/account',
          title: 'Email & Security',
          description: 'Update your sign-in email, change your password, or delete your account.',
          meta: email,
          keywords: ['email', 'password', 'security', 'delete', 'danger zone', 'login'],
          icon: 'M12 15v2m-6 4h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2Zm10-10V7a4 4 0 0 0-8 0v4h8Z',
        },
        {
          href: '/settings/billing',
          title: 'Plan & Billing',
          description: 'Your plan, what it includes, and billing status.',
          keywords: ['plan', 'billing', 'subscription', 'pricing', 'upgrade', 'tier'],
          icon: 'M12 2v20M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
        },
        {
          href: '/settings/notifications',
          title: 'Notifications',
          description: 'Pick which updates show up in your notification feed and bell.',
          keywords: ['notifications', 'bell', 'alerts', 'reminders', 'mute', 'digest', 'email'],
          icon: 'M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0v1a3 3 0 0 1-6 0v-1m6 0H9',
        },
      ],
    },
    {
      heading: 'Automation',
      items: [
        {
          href: '/settings/automation',
          title: 'Automation',
          description: 'How often unbilled time is drafted into invoices — everything produces drafts you review.',
          meta: CADENCE_LABELS[cadence],
          keywords: ['automation', 'invoice', 'draft', 'schedule', 'cadence', 'weekly', 'daily', 'monthly', 'recurring'],
          icon: 'M13 2 3 14h7l-1 8 10-12h-7l1-8Z',
        },
        {
          href: '/settings/api-keys',
          title: 'API Keys',
          description: 'Create and revoke bearer keys for polling events or writing records.',
          meta: keyCount === 1 ? '1 active' : `${keyCount} active`,
          keywords: ['api', 'keys', 'bearer', 'token', 'events', 'make', 'n8n', 'zapier'],
          icon: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777Zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4',
        },
        {
          href: '/settings/webhooks',
          title: 'Webhooks',
          description: 'Push selected activity updates to your HTTPS endpoints and check deliveries.',
          meta: webhookCount === 1 ? '1 endpoint' : `${webhookCount} endpoints`,
          keywords: ['webhooks', 'endpoint', 'url', 'hmac', 'signature', 'events', 'deliveries'],
          icon: 'M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2m15.43 1.98A4 4 0 0 0 22 13c0-2.21-1.79-4-4-4h-1.26A8 8 0 1 0 3 16.29',
        },
        {
          href: '/settings/calendar',
          title: 'Calendar Sync',
          description: 'Subscribe to your scheduled calls from Google, Apple, or Outlook Calendar.',
          meta: calendarEnabled ? 'Enabled' : 'Off',
          keywords: ['calendar', 'ics', 'feed', 'google', 'apple', 'outlook', 'calls', 'sync'],
          icon: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
        },
      ],
    },
    {
      heading: 'Support',
      items: [
        {
          href: '/settings/feedback',
          title: 'Send Feedback',
          description: 'Found a bug or have an idea? Message the team directly.',
          keywords: ['feedback', 'bug', 'idea', 'report', 'help', 'support'],
          icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10Z',
        },
      ],
    },
  ]

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Settings"
        description="Choose a category below to manage your workspace, account, or automations."
      >
        <span className={`${card} px-3 py-1.5 text-sm text-ink-2`}>{email}</span>
      </PageHeader>

      <SettingsDirectory groups={groups} />
    </div>
  )
}
