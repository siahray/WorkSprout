'use server'

import { logError } from '@/lib/log'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { ATTACHMENT_BUCKET, isAllowedMimeType } from '@/lib/attachments'
import { buildPaymentClaimScreenshotPath, MAX_SCREENSHOT_BYTES, claimError } from '@/lib/payment-methods'
import { encryptField } from '@/lib/field-crypto'
import { isUuid, money, text } from '@/lib/validation'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { clientKey } from '@/lib/abuse-limit'
import { allowShared } from '@/lib/shared-rate-limit'

export type PaymentClaimState = { error?: string; ok?: boolean }

// Submitted anonymously from the public invoice page. There is no session to
// authorize this with, so the service role does the write; the only thing
// gating it is the invoice's own unguessable `public_token`, same as every
// other action a client can take from that page.
export async function submitPaymentClaim(_prev: PaymentClaimState, formData: FormData): Promise<PaymentClaimState> {
  if (!(await allowShared(`claim:${clientKey(await headers())}`, 10, 10 * 60_000))) {
    return { error: 'Too many submissions from this network — wait a few minutes and try again.' }
  }

  const token = text(formData, 'token')
  const methodId = text(formData, 'payment_method_id')
  const senderAccountName = text(formData, 'sender_account_name')
  const senderAccountNumber = text(formData, 'sender_account_number')
  const referenceNumber = text(formData, 'reference_number')
  const amount = money(formData, 'amount')
  const currencyInput = text(formData, 'currency')
  const screenshot = formData.get('screenshot')

  if (!isUuid(token)) return { error: 'That invoice could not be found.' }
  if (!isUuid(methodId)) return { error: 'Choose how you paid.' }
  if (!senderAccountName) return { error: 'Enter the account name you paid from.' }
  if (!senderAccountNumber) return { error: 'Enter the account number you paid from.' }
  if (!referenceNumber) return { error: 'Enter the reference or transaction number.' }
  if (!amount || amount <= 0) return { error: 'Enter the amount you sent.' }
  if (!(screenshot instanceof File) || screenshot.size === 0) {
    return { error: 'Attach a screenshot of the payment.' }
  }
  if (!isAllowedMimeType(screenshot.type) || !screenshot.type.startsWith('image/')) {
    return { error: 'The screenshot must be an image.' }
  }
  if (screenshot.size > MAX_SCREENSHOT_BYTES) {
    return { error: 'That screenshot is too large — keep it under 10 MB.' }
  }

  const admin = createAdminClient()

  const { data: invoice } = await admin
    .from('invoices')
    .select('id, user_id, client_id, currency')
    .eq('public_token', token)
    .maybeSingle()
  if (!invoice) return { error: 'That invoice could not be found.' }

  // The claim amount is in whatever currency the client actually sent; it is
  // converted to the invoice currency when the owner confirms the claim.
  const paidCurrency =
    currencyInput && isCurrency(currencyInput) ? normalizeCurrency(currencyInput) : normalizeCurrency(invoice.currency)

  const { data: method } = await admin
    .from('payment_methods')
    .select('id')
    .eq('id', methodId)
    .eq('user_id', invoice.user_id)
    .is('archived_at', null)
    .maybeSingle()
  if (!method) return { error: 'That payment method is no longer available — refresh the page.' }

  const path = buildPaymentClaimScreenshotPath(invoice.user_id, invoice.id, screenshot.name)
  const { error: uploadError } = await admin.storage
    .from(ATTACHMENT_BUCKET)
    .upload(path, screenshot, { contentType: screenshot.type, upsert: false })
  if (uploadError) {
    logError('upload payment claim screenshot failed', { error: uploadError })
    return { error: 'Could not upload the screenshot — please try again.' }
  }

  const { error } = await admin.from('payment_claims').insert({
    user_id: invoice.user_id,
    invoice_id: invoice.id,
    client_id: invoice.client_id,
    payment_method_id: method.id,
    sender_account_name: senderAccountName,
    sender_account_number: encryptField(senderAccountNumber) ?? senderAccountNumber,
    reference_number: referenceNumber,
    amount,
    currency: paidCurrency,
    screenshot_path: path,
  })
  if (error) {
    await admin.storage.from(ATTACHMENT_BUCKET).remove([path])
    logError('create payment claim failed', { error })
    return { error: claimError(error) }
  }

  return { ok: true }
}
