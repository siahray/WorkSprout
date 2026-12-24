import type { SupabaseClient } from '@supabase/supabase-js'
import { coerceTaxes } from '@/lib/tax'
import type { QuotationRate } from './quotation-form'

// Shared loader for the new/edit quotation pages: clients (with currency for
// the default), their projects, the rate card, and the profile's default
// taxes — the same charges new invoices start with.
export async function loadQuotationFormData(supabase: SupabaseClient, userId: string, preselectClientId?: string | null) {
  const clientQuery = supabase.from('clients').select('id, name, currency').is('deleted_at', null).order('name', { ascending: true })
  const [clientsRes, projectsRes, profileRes, ratesRes] = await Promise.all([
    preselectClientId
      ? clientQuery.or(`archived_at.is.null,id.eq.${preselectClientId}`)
      : clientQuery.is('archived_at', null),
    supabase.from('projects').select('id, name, client_id').is('deleted_at', null).order('name', { ascending: true }),
    supabase.from('profiles').select('taxes').eq('id', userId).maybeSingle(),
    supabase.from('service_rates').select('id, name, unit, unit_rate, currency, inclusions, extra_revision_rate').order('created_at', { ascending: true }),
  ])

  return {
    clients: (clientsRes.data ?? []) as { id: string; name: string; currency: string | null }[],
    projects: (projectsRes.data ?? []) as { id: string; name: string; client_id: string }[],
    taxes: coerceTaxes(profileRes.data?.taxes),
    rates: (ratesRes.data ?? []) as QuotationRate[],
  }
}
