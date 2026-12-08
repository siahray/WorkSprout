'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { convertAmount } from '@/lib/fx'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { normalizeRateUnit } from '@/lib/service-rates'
import { isUuid, money, optionalText, text, type FormState } from '@/lib/validation'

function readRate(formData: FormData) {
  const unitRateRaw = text(formData, 'unit_rate')
  return {
    name: text(formData, 'name'),
    unit: text(formData, 'unit'),
    unitRateRaw,
    unitRate: unitRateRaw ? money(formData, 'unit_rate') : null,
    currency: optionalText(formData, 'currency'),
  }
}

function validateRate(values: ReturnType<typeof readRate>): string | null {
  if (!values.name) return 'Give the rate a name.'
  if (values.name.length > 200) return 'Keep the name under 200 characters.'
  if (values.unitRate === null || values.unitRate <= 0) return 'Enter a rate greater than zero.'
  if (values.unitRateRaw && values.unitRate === null) return 'Enter a valid rate.'
  if (values.currency && !isCurrency(values.currency)) return 'Choose a valid currency.'
  return null
}

export async function createServiceRate(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = readRate(formData)
  const invalid = validateRate(values)
  if (invalid) return { error: invalid }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase.from('service_rates').insert({
    user_id: userId,
    name: values.name,
    unit: normalizeRateUnit(values.unit || 'unit'),
    unit_rate: values.unitRate,
    currency: normalizeCurrency(values.currency),
  })

  if (error) {
    logError('create service rate failed', { error })
    return { error: 'Could not save the rate — please try again.' }
  }

  revalidatePath('/invoices/rates')
  redirect('/invoices/rates')
}

export async function updateServiceRate(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const values = readRate(formData)
  const invalid = validateRate(values)
  if (!isUuid(id)) return { error: 'That rate could not be found.' }
  if (invalid) return { error: invalid }

  const supabase = await createClient()
  const { error } = await supabase
    .from('service_rates')
    .update({
      name: values.name,
      unit: normalizeRateUnit(values.unit || 'unit'),
      unit_rate: values.unitRate,
      currency: normalizeCurrency(values.currency),
    })
    .eq('id', id)

  if (error) {
    logError('update service rate failed', { error })
    return { error: 'Could not save the rate — please try again.' }
  }

  revalidatePath('/invoices/rates')
  redirect('/invoices/rates')
}

export async function deleteServiceRate(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That rate could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('service_rates')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('delete service rate failed', { error })
    return { error: 'Could not delete the rate — please try again.' }
  }
  if (!data) return { error: 'That rate could not be found.' }

  revalidatePath('/invoices/rates')
  return { ok: 'Rate deleted.' }
}

// The invoice builder calls this when a picked rate's currency differs from
// the invoice's — the line needs a number in the invoice's currency, and only
// the server can reach the FX cache.
export async function convertServiceRate(
  rateId: string,
  toCurrency: string,
): Promise<{ ok: true; unit_rate: number } | { ok: false; error: string }> {
  if (!isUuid(rateId) || !isCurrency(toCurrency)) {
    return { ok: false, error: 'That rate could not be found.' }
  }

  const supabase = await createClient()
  const { data: rate } = await supabase
    .from('service_rates')
    .select('unit_rate, currency')
    .eq('id', rateId)
    .maybeSingle()
  if (!rate) return { ok: false, error: 'That rate could not be found.' }

  const target = normalizeCurrency(toCurrency)
  const source = normalizeCurrency(rate.currency)
  if (source === target) {
    return { ok: true, unit_rate: Number(rate.unit_rate) }
  }

  const converted = await convertAmount(supabase, Number(rate.unit_rate), source, target)
  if (converted === null) {
    return { ok: false, error: 'No exchange rate is available for that currency pair right now.' }
  }
  return { ok: true, unit_rate: converted }
}
