'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { ATTACHMENT_BUCKET, isAllowedMimeType } from '@/lib/attachments'
import { buildPaymentMethodQrPath, isPaymentMethodCategory, MAX_QR_BYTES } from '@/lib/payment-methods'
import { encryptField } from '@/lib/field-crypto'
import { isUuid, text, type FormState } from '@/lib/validation'

function readFields(formData: FormData) {
  return {
    category: text(formData, 'category'),
    label: text(formData, 'label'),
    accountName: text(formData, 'account_name'),
    accountNumber: text(formData, 'account_number'),
  }
}

export async function createPaymentMethod(_prev: FormState, formData: FormData): Promise<FormState> {
  const { category, label, accountName, accountNumber } = readFields(formData)
  const qr = formData.get('qr_code')

  if (!isPaymentMethodCategory(category)) return { error: 'Choose a category.' }
  if (!label) return { error: 'Give this method a name, e.g. "GCash".' }
  if (!accountName) return { error: 'Enter the account name.' }
  if (!accountNumber) return { error: 'Enter the account number.' }
  if (!(qr instanceof File) || qr.size === 0) return { error: 'Upload a QR code image.' }
  if (!isAllowedMimeType(qr.type) || !qr.type.startsWith('image/')) {
    return { error: 'The QR code must be an image (PNG, JPG or WebP).' }
  }
  if (qr.size > MAX_QR_BYTES) return { error: 'That image is too large — keep it under 5 MB.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const path = buildPaymentMethodQrPath(userId, qr.name)
  const { error: uploadError } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .upload(path, qr, { contentType: qr.type, upsert: false })
  if (uploadError) {
    logError('upload payment method qr failed', { error: uploadError })
    return { error: 'Could not upload the QR code — please try again.' }
  }

  const { error } = await supabase.from('payment_methods').insert({
    user_id: userId,
    category,
    label,
    account_name: accountName,
    account_number: encryptField(accountNumber) ?? accountNumber,
    qr_code_path: path,
  })
  if (error) {
    await supabase.storage.from(ATTACHMENT_BUCKET).remove([path])
    logError('create payment method failed', { error })
    return { error: 'Could not add that payment method — please try again.' }
  }

  revalidatePath('/invoices/payment-methods')
  return { ok: 'Payment method added.' }
}

// The QR code is optional on edit — pick a new one to replace it, or leave
// the field empty to keep the one already on file.
export async function updatePaymentMethod(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const { category, label, accountName, accountNumber } = readFields(formData)
  const qr = formData.get('qr_code')

  if (!isUuid(id)) return { error: 'That payment method could not be found.' }
  if (!isPaymentMethodCategory(category)) return { error: 'Choose a category.' }
  if (!label) return { error: 'Give this method a name, e.g. "GCash".' }
  if (!accountName) return { error: 'Enter the account name.' }
  if (!accountNumber) return { error: 'Enter the account number.' }

  const replacing = qr instanceof File && qr.size > 0
  if (replacing) {
    if (!isAllowedMimeType(qr.type) || !qr.type.startsWith('image/')) {
      return { error: 'The QR code must be an image (PNG, JPG or WebP).' }
    }
    if (qr.size > MAX_QR_BYTES) return { error: 'That image is too large — keep it under 5 MB.' }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: existing } = await supabase
    .from('payment_methods')
    .select('qr_code_path')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (!existing) return { error: 'That payment method could not be found.' }

  let path = existing.qr_code_path as string
  if (replacing) {
    path = buildPaymentMethodQrPath(userId, qr.name)
    const { error: uploadError } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, qr, { contentType: qr.type, upsert: false })
    if (uploadError) {
      logError('upload replacement payment method qr failed', { error: uploadError })
      return { error: 'Could not upload the new QR code — please try again.' }
    }
  }

  const { error } = await supabase
    .from('payment_methods')
    .update({ category, label, account_name: accountName, account_number: encryptField(accountNumber) ?? accountNumber, qr_code_path: path })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    if (replacing) await supabase.storage.from(ATTACHMENT_BUCKET).remove([path])
    logError('update payment method failed', { error })
    return { error: 'Could not save that payment method — please try again.' }
  }

  if (replacing && existing.qr_code_path) {
    await supabase.storage.from(ATTACHMENT_BUCKET).remove([existing.qr_code_path as string])
  }

  revalidatePath('/invoices/payment-methods')
  return { ok: 'Payment method saved.' }
}

export async function archivePaymentMethod(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That payment method could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('payment_methods')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    logError('archive payment method failed', { error })
    return { error: 'Could not remove that payment method — please try again.' }
  }

  revalidatePath('/invoices/payment-methods')
  return { ok: 'Payment method removed.' }
}
