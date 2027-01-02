'use server'

import { randomBytes, randomUUID } from 'node:crypto'
import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { removeAttachmentObjects } from '@/lib/attachments-server'
import { generateApiKey } from '@/lib/api-keys'
import { parseWebhookEventFilter, validateWebhookUrl } from '@/lib/webhooks'
import { encryptField } from '@/lib/field-crypto'
import { checkBreachedPassword } from '@/lib/password-check'
import { cacheDelete } from '@/lib/cache'
import { isInvoiceCadence } from '@/lib/automations/cadence'
import { parseAutomationPrefs } from '@/lib/automation-prefs'
import { round2, type Tax } from '@/lib/tax'
import { isEmail, isUuid, optionalText, text, type FormState } from '@/lib/validation'
import { featureError, resolvePlan } from '@/lib/plans'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { redenominateCurrency } from '@/lib/currency-migration'
import { NOTIFICATION_GROUPS } from '@/lib/notifications'

// Parses the charges payload shared by the charges form: the taxes JSON
// hidden input plus the optional late-fee fields.
function parseCharges(formData: FormData): { taxes: Tax[] } | { error: string } {
  let rawTaxes: unknown
  try {
    rawTaxes = JSON.parse(text(formData, 'taxes') || '[]')
  } catch {
    return { error: 'Those charge settings could not be read — please try again.' }
  }
  if (!Array.isArray(rawTaxes)) {
    return { error: 'Those charge settings could not be read — please try again.' }
  }

  const taxes: Tax[] = []
  for (const entry of rawTaxes) {
    if (!entry || typeof entry !== 'object') continue
    const label = String((entry as { label?: unknown }).label ?? '').trim()
    const rate = Number((entry as { rate?: unknown }).rate)
    if (!label) continue
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) {
      return { error: `Enter a rate between 0 and 100 for "${label}".` }
    }
    taxes.push({ label: label.slice(0, 60), rate: round2(rate) })
  }
  if (taxes.length > 12) return { error: 'You can add up to 12 charges.' }

  if (formData.get('late_fee_enabled') === 'on') {
    const lateFeeLabel = text(formData, 'late_fee_label').trim() || 'Late fee'
    const lateFeeRate = Number(text(formData, 'late_fee_rate'))
    if (!Number.isFinite(lateFeeRate) || lateFeeRate <= 0 || lateFeeRate > 100) {
      return { error: 'Enter a late fee rate between 0 and 100.' }
    }
    taxes.push({
      label: lateFeeLabel.slice(0, 60),
      rate: round2(lateFeeRate),
      kind: 'late_fee',
    })
  }

  return { taxes }
}

function revalidateSettings() {
  revalidatePath('/settings')
  revalidatePath('/settings/business')
  revalidatePath('/', 'layout')
}

// "Your details" card: sender identity + home currency. Scoped to its own
// columns — saving here must never touch `taxes`.
export async function updateProfileDetails(_prev: FormState, formData: FormData): Promise<FormState> {
  const fullName = optionalText(formData, 'full_name')
  const businessName = optionalText(formData, 'business_name')
  const businessAddress = optionalText(formData, 'business_address')
  const businessPhone = optionalText(formData, 'business_phone')
  const currency = optionalText(formData, 'currency')

  if (currency && !isCurrency(currency)) {
    return { error: 'Choose a valid home currency.' }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // A home-currency change re-denominates every record still in the old
  // currency at today's rate — clients, projects, rate card, invoices,
  // quotations, expenses, recurring templates. Runs before the profile
  // update so a failure leaves the old currency in place and a re-save
  // retries the remaining rows (the conversion only touches `from` rows).
  if (currency) {
    const target = normalizeCurrency(currency)
    const { data: profile } = await supabase
      .from('profiles')
      .select('currency')
      .eq('id', userId)
      .maybeSingle()
    const current = normalizeCurrency(profile?.currency)
    if (target !== current) {
      const result = await redenominateCurrency(supabase, userId, current, target)
      if (!result.ok) return { error: result.error }
    }
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: fullName,
      business_name: businessName,
      business_address: businessAddress,
      business_phone: businessPhone,
      currency: currency ? currency.toUpperCase() : undefined,
    })
    .eq('id', userId)

  if (error) {
    logError('update profile details failed', { error })
    return { error: 'Could not save your details — please try again.' }
  }

  revalidateSettings()
  await cacheDelete(`currency:${userId}`)
  return { ok: 'Details saved.' }
}

// "Charges" card: taxes + optional late fee. Scoped to `taxes` only.
export async function updateProfileCharges(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCharges(formData)
  if ('error' in parsed) return { error: parsed.error }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ taxes: parsed.taxes })
    .eq('id', userId)

  if (error) {
    logError('update profile charges failed', { error })
    return { error: 'Could not save your charges — please try again.' }
  }

  revalidateSettings()
  return { ok: 'Charges saved.' }
}

// Changes the signed-in user's password. The current password is verified by
// re-authenticating first, then the new one is set on the session user.
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const current = String(formData.get('current_password') ?? '')
  const next = String(formData.get('new_password') ?? '')
  const confirm = String(formData.get('confirm_password') ?? '')

  if (!current) return { error: 'Enter your current password.' }
  if (next.length < 8) return { error: 'Choose a new password with at least 8 characters.' }
  if (next !== confirm) return { error: 'The new passwords do not match.' }
  if (next === current) return { error: 'Your new password must differ from your current one.' }

  const breach = await checkBreachedPassword(next)
  if (breach.breached) {
    return { error: 'That password appears in a known data breach — choose a different one.' }
  }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const email = claimsData?.claims?.email
  if (!email) return { error: 'Your session expired — sign in again.' }

  const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: current })
  if (verifyError) {
    if (verifyError.code === 'invalid_credentials' || /invalid login credentials/i.test(verifyError.message)) {
      return { error: 'Your current password is incorrect.' }
    }
    logError('password verify failed', { error: verifyError })
    return { error: 'Could not verify your current password — please try again.' }
  }

  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) {
    if (/different|same password/i.test(error.message)) {
      return { error: 'Your new password must differ from your current one.' }
    }
    logError('password update failed', { error })
    return { error: 'Could not update your password — please try again.' }
  }

  return { ok: 'Password updated.' }
}

// API keys authenticate the integration API (openapi/work-sprout.v1.yaml) for
// external tools. Unlike FormState this carries the raw key back, because it is
// shown exactly once: only a hash is stored, so it can never be displayed again.
export type ApiKeyFormState = FormState & {
  createdKey?: string
  createdName?: string
}

const MAX_ACTIVE_KEYS = 10

export async function createApiKey(
  _prev: ApiKeyFormState,
  formData: FormData,
): Promise<ApiKeyFormState> {
  const name = text(formData, 'name') || 'API key'
  if (name.length > 80) return { error: 'Give the key a name of 80 characters or fewer.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const gateError = featureError(await resolvePlan(supabase, userId), 'apiAccess')
  if (gateError) return { error: gateError }

  // A modest ceiling keeps a stray loop from piling up live credentials.
  const { count, error: countError } = await supabase
    .from('api_keys')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('revoked_at', null)
  if (countError) {
    logError('count api keys failed', { error: countError })
    return { error: 'Could not create the key — please try again.' }
  }
  if ((count ?? 0) >= MAX_ACTIVE_KEYS) {
    return { error: `You already have ${MAX_ACTIVE_KEYS} active keys. Revoke one first.` }
  }

  const { raw, hash, prefix } = generateApiKey()
  // `.select()` so a row that silently fails to land is an error, not a success.
  const { data: inserted, error } = await supabase
    .from('api_keys')
    .insert({ user_id: userId, name, key_hash: hash, prefix })
    .select('id')
    .maybeSingle()
  if (error || !inserted) {
    logError('create api key failed', { error })
    return { error: 'Could not create the key — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/api-keys')
  return {
    ok: 'Key created. Copy it now — it will not be shown again.',
    createdKey: raw,
    createdName: name,
  }
}

export async function revokeApiKey(id: string): Promise<void> {
  if (!isUuid(id)) return

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return

  // Revoked rather than deleted, so the row survives as an audit trail and
  // `last_used_at` still shows when the key was last seen.
  const { error } = await supabase
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .is('revoked_at', null)
  if (error) logError('revoke api key failed', { error })

  revalidatePath('/settings')
  revalidatePath('/settings/api-keys')
}

// --- Webhook endpoints ---------------------------------------------------------
//
// Like API keys, the signing secret is returned exactly once: delivery needs
// the raw value, so it is stored — but the UI only ever shows it at creation.

export type WebhookFormState = FormState & {
  createdSecret?: string
  createdUrl?: string
}

const MAX_WEBHOOK_ENDPOINTS = 10

export async function createWebhookEndpoint(
  _prev: WebhookFormState,
  formData: FormData,
): Promise<WebhookFormState> {
  const url = text(formData, 'url').trim()
  const allEvents = formData.get('all_events') === 'on'
  const selected = formData.getAll('events').map((v) => (typeof v === 'string' ? v : ''))

  const check = validateWebhookUrl(url)
  if (!check.ok) return { error: check.error }

  const events = parseWebhookEventFilter({ allEvents, selected })
  if (!events) {
    return { error: 'Choose at least one event, or select “All events”.' }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const gateError = featureError(await resolvePlan(supabase, userId), 'webhooks')
  if (gateError) return { error: gateError }

  const { count, error: countError } = await supabase
    .from('webhook_endpoints')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  if (countError) {
    logError('count webhook endpoints failed', { error: countError })
    return { error: 'Could not create the endpoint — please try again.' }
  }
  if ((count ?? 0) >= MAX_WEBHOOK_ENDPOINTS) {
    return { error: `You already have ${MAX_WEBHOOK_ENDPOINTS} webhook endpoints. Remove one first.` }
  }

  const secret = randomBytes(32).toString('hex')
  const { error } = await supabase.from('webhook_endpoints').insert({
    user_id: userId,
    url: check.url.toString(),
    secret: encryptField(secret) ?? secret,
    events,
  })
  if (error) {
    logError('create webhook endpoint failed', { error })
    return { error: 'Could not save the endpoint — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/webhooks')
  return {
    ok: 'Webhook endpoint created. Copy the signing secret now — it will not be shown again.',
    createdSecret: secret,
    createdUrl: check.url.toString(),
  }
}

export async function setWebhookEndpointActive(id: string, active: boolean): Promise<void> {
  if (!isUuid(id)) return

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return

  const { error } = await supabase
    .from('webhook_endpoints')
    .update({ active })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) logError('set webhook endpoint active failed', { error })

  revalidatePath('/settings')
  revalidatePath('/settings/webhooks')
}

export async function deleteWebhookEndpoint(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That endpoint could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // Deliveries cascade with the endpoint; pending ones simply stop existing.
  const { error } = await supabase
    .from('webhook_endpoints')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    logError('delete webhook endpoint failed', { error })
    return { error: 'Could not remove the endpoint — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/webhooks')
  return { ok: 'Webhook endpoint removed.' }
}

// --- Account lifecycle (Phase 6) ----------------------------------------------

// Email change goes through Supabase Auth: it sends a confirmation link to the
// NEW address, and the change only applies once that link is clicked. We also
// mirror the value onto profiles.email, which the app reads for display and
// inbox-address assignment.
export async function changeEmail(_prev: FormState, formData: FormData): Promise<FormState> {
  const next = text(formData, 'new_email')
  if (!isEmail(next)) return { error: 'Enter a valid email address.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  const current = claimsData?.claims?.email as string | undefined
  if (!userId) return { error: 'Your session expired — sign in again.' }
  if (current && next.toLowerCase() === current.toLowerCase()) {
    return { error: 'That is already your email address.' }
  }

  const { error } = await supabase.auth.updateUser({ email: next })
  if (error) {
    logError('email update failed', { error })
    return { error: 'Could not start the email change — please try again.' }
  }

  // Best-effort mirror; auth remains the source of truth once confirmed.
  await supabase.from('profiles').update({ email: next }).eq('id', userId)

  return { ok: `Confirmation sent to ${next} — the change applies once you click the link.` }
}

// Permanent account deletion. Order matters: Storage objects are not covered
// by FK cascades, so every file the user owns is removed first, then the auth
// user is deleted — auth.users → profiles → every owned row cascades.
export async function deleteAccount(_prev: FormState, formData: FormData): Promise<FormState> {
  const confirmation = text(formData, 'confirmation')
  if (confirmation !== 'DELETE') {
    return { error: 'Type DELETE to confirm account deletion.' }
  }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const admin = createAdminClient()

  const [{ data: attachmentRows }, { data: methodRows }] = await Promise.all([
    admin.from('attachments').select('path').eq('user_id', userId),
    admin.from('payment_methods').select('qr_code_path').eq('user_id', userId),
  ])
  const paths = [
    ...(attachmentRows ?? []).map((r) => r.path as string),
    ...(methodRows ?? []).map((r) => r.qr_code_path as string | null).filter((p): p is string => Boolean(p)),
  ]
  await removeAttachmentObjects(admin, paths)

  const { error } = await admin.auth.admin.deleteUser(userId)
  if (error) {
    logError('account deletion failed', { error })
    return { error: 'Could not delete the account — please try again or contact support.' }
  }

  await supabase.auth.signOut()
  redirect('/')
}

// --- Calendar subscribe feed ----------------------------------------------------
// The feed URL carries a random uuid as its only credential; enable generates
// one, reset rotates it (revoking old subscriptions), disable clears it.

export async function enableCalendarFeed(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ calendar_token: randomUUID() })
    .eq('id', userId)
    .is('calendar_token', null)
  if (error) {
    logError('enable calendar feed failed', { error })
    return { error: 'Could not enable the calendar feed — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/calendar')
  return { ok: 'Calendar feed enabled.' }
}

export async function resetCalendarToken(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ calendar_token: randomUUID() })
    .eq('id', userId)
  if (error) {
    logError('reset calendar token failed', { error })
    return { error: 'Could not reset the calendar link — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/calendar')
  return { ok: 'Calendar link regenerated — update your subscribed calendars.' }
}

export async function disableCalendarFeed(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ calendar_token: null })
    .eq('id', userId)
  if (error) {
    logError('disable calendar feed failed', { error })
    return { error: 'Could not disable the calendar feed — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/calendar')
  return { ok: 'Calendar feed disabled.' }
}

// Saves the user's automation preferences — every toggle plus per-automation
// parameters. Everything produces drafts and notifications; nothing is sent
// to clients automatically regardless of these settings.
export async function updateAutomationPrefs(_prev: FormState, formData: FormData): Promise<FormState> {
  const cadence = String(formData.get('invoiceCadence') ?? '')
  if (!isInvoiceCadence(cadence)) {
    return { error: 'Pick a valid invoice schedule.' }
  }

  // "3, 7, 14" → [3, 7, 14]; blanks and junk are dropped by the parser.
  const reminderDays = String(formData.get('overdueReminderDays') ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)

  const prefs = parseAutomationPrefs({
    invoiceCadence: cadence,
    invoiceDueDays: Number(formData.get('invoiceDueDays')),
    autoInvoiceIdle: formData.get('autoInvoiceIdle') === 'on',
    autoInvoiceIdleHours: Number(formData.get('autoInvoiceIdleHours')),
    projectFinalInvoice: formData.get('projectFinalInvoice') === 'on',
    recurringInvoices: formData.get('recurringInvoices') === 'on',
    autoSendRecurring: formData.get('autoSendRecurring') === 'on',
    overdueReminders: formData.get('overdueReminders') === 'on',
    overdueReminderDays: reminderDays,
    callReminders: formData.get('callReminders') === 'on',
    callReminder3d: formData.get('callReminder3d') === 'on',
    callReminderDay: formData.get('callReminderDay') === 'on',
    callReminderHour: formData.get('callReminderHour') === 'on',
    dailyBrief: formData.get('dailyBrief') === 'on',
    dailyBriefHour: Number(formData.get('dailyBriefHour')),
    callFollowup: formData.get('callFollowup') === 'on',
    timerAutostop: formData.get('timerAutostop') === 'on',
    autostopHours: Number(formData.get('autostopHours')),
    paymentBump: formData.get('paymentBump') === 'on',
    paymentBumpDays: Number(formData.get('paymentBumpDays')),
    quoteFollowup: formData.get('quoteFollowup') === 'on',
    quoteFollowupDays: Number(formData.get('quoteFollowupDays')),
    quoteAutoProject: formData.get('quoteAutoProject') === 'on',
    progressBilling: formData.get('progressBilling') === 'on',
  })

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ automation_prefs: prefs })
    .eq('id', userId)
  if (error) {
    logError('update automation prefs failed', { error })
    return { error: 'Could not save your automation settings — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/automation')
  return { ok: 'Automation settings saved.' }
}

// Notification group toggles — stored as { groupId: false } for muted groups;
// anything absent stays enabled so new groups default to on. The form posts a
// JSON map because unchecked checkboxes submit nothing.
export async function updateNotificationPrefs(_prev: FormState, formData: FormData): Promise<FormState> {
  let prefs: Record<string, unknown>
  try {
    prefs = JSON.parse(text(formData, 'prefs') || '{}') as Record<string, unknown>
  } catch {
    return { error: 'Those notification settings could not be read — please try again.' }
  }
  const validIds = new Set<string>(NOTIFICATION_GROUPS.map((g) => g.id))
  const clean: Record<string, boolean> = {}
  for (const [id, value] of Object.entries(prefs)) {
    if (validIds.has(id) && value === false) clean[id] = false
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('profiles')
    .update({ notification_prefs: clean })
    .eq('id', userId)
  if (error) {
    logError('update notification prefs failed', { error })
    return { error: 'Could not save your notification settings — please try again.' }
  }

  revalidatePath('/settings')
  revalidatePath('/settings/notifications')
  revalidatePath('/notifications')
  return { ok: 'Notification settings saved.' }
}
