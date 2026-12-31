import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { formatDate } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'
import { card } from '@/lib/ui'
import { ApiKeysCard, type ApiKeyRow } from '../api-keys'
import { SettingsSubpage } from '../settings-shell'
import { featureAllowed, resolvePlan } from '@/lib/plans'
import { UpgradePrompt } from '@/components/upgrade-prompt'

export const metadata: Metadata = {
  title: 'API Keys · WorkSprout',
}

export default async function ApiKeysSettingsPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const plan = await resolvePlan(supabase, userId)
  if (!featureAllowed(plan, 'apiAccess')) {
    return <UpgradePrompt feature="apiAccess" title="API Keys" plan={plan} />
  }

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

  return (
    <SettingsSubpage
      group="Automation"
      title="API keys"
      description="Create and revoke bearer keys for polling events or writing records."
    >
      <div className={`${card} p-6`}>
        <ApiKeysCard keys={keys} />
      </div>
    </SettingsSubpage>
  )
}
