'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { convertAmount, fxRate } from '@/lib/fx'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { parseInclusionsField, normalizeRateUnit } from '@/lib/service-rates'
import { isUuid, money, optionalText, text, type FormState } from '@/lib/validation'

function readRevisionsIncluded(raw: string): number | null | 'invalid' {
  if (!raw) return null
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > 100) return 'invalid'
  return n
}

function readExtraRevisionRate(formData: FormData): { raw: string; value: number | null } {
  const raw = text(formData, 'extra_revision_rate')
  return { raw, value: raw ? money(formData, 'extra_revision_rate') : null }
}

function readRate(formData: FormData) {
  const unitRateRaw = text(formData, 'unit_rate')
  const revisionsRaw = text(formData, 'revisions_included')
  const extra = readExtraRevisionRate(formData)
  return {
    name: text(formData, 'name'),
    unit: text(formData, 'unit'),
    unitRateRaw,
    unitRate: unitRateRaw ? money(formData, 'unit_rate') : null,
    currency: optionalText(formData, 'currency'),
    inclusions: parseInclusionsField(text(formData, 'inclusions')),
    revisionsIncludedRaw: revisionsRaw,
    revisionsIncluded: readRevisionsIncluded(revisionsRaw),
    extraRevisionRaw: extra.raw,
    extraRevisionRate: extra.value,
  }
}

function validateRate(values: ReturnType<typeof readRate>): string | null {
  if (!values.name) return 'Give the rate a name.'
  if (values.name.length > 200) return 'Keep the name under 200 characters.'
  if (values.unitRate === null || values.unitRate <= 0) return 'Enter a rate greater than zero.'
  if (values.unitRateRaw && values.unitRate === null) return 'Enter a valid rate.'
  if (values.currency && !isCurrency(values.currency)) return 'Choose a valid currency.'
  if (values.revisionsIncluded === 'invalid') {
    return 'Enter a whole number of included revisions (0–100), or leave it blank.'
  }
  if (values.extraRevisionRaw && (values.extraRevisionRate === null || values.extraRevisionRate <= 0)) {
    return 'Enter a valid extra revision price, or leave it blank.'
  }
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
    inclusions: values.inclusions,
    revisions_included: values.revisionsIncluded === 'invalid' ? null : values.revisionsIncluded,
    extra_revision_rate: values.extraRevisionRate,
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
      inclusions: values.inclusions,
      revisions_included: values.revisionsIncluded === 'invalid' ? null : values.revisionsIncluded,
      extra_revision_rate: values.extraRevisionRate,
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
  amount?: number,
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
  const sourceAmount = amount != null && Number.isFinite(amount) && amount > 0 ? amount : Number(rate.unit_rate)
  if (source === target) {
    return { ok: true, unit_rate: sourceAmount }
  }

  const converted = await convertAmount(supabase, sourceAmount, source, target)
  if (converted === null) {
    return { ok: false, error: 'No exchange rate is available for that currency pair right now.' }
  }
  return { ok: true, unit_rate: converted }
}

// Convert a batch of amounts between currencies with a single rate lookup —
// used when a form's currency changes and every existing line must follow.
export async function convertAmounts(
  from: string,
  to: string,
  amounts: number[],
): Promise<{ ok: true; amounts: number[] } | { ok: false; error: string }> {
  if (!isCurrency(from) || !isCurrency(to)) {
    return { ok: false, error: 'Choose a valid currency.' }
  }
  const source = normalizeCurrency(from)
  const target = normalizeCurrency(to)
  if (source === target) return { ok: true, amounts }
  if (amounts.length === 0 || amounts.some((a) => !Number.isFinite(a))) {
    return { ok: false, error: 'Those amounts could not be read.' }
  }

  const supabase = await createClient()
  const rate = await fxRate(supabase, source, target)
  if (rate === null) {
    return { ok: false, error: `No exchange rate is available for ${source} → ${target} right now.` }
  }
  return { ok: true, amounts: amounts.map((a) => Math.round(a * rate * 100) / 100) }
}
