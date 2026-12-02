// QR-code payment methods a freelancer can list, and the claims clients submit
// against them. See supabase/migrations/20261201120000_payment_methods.sql.

export type PaymentMethodCategory = 'ewallet' | 'bank'

export const PAYMENT_METHOD_CATEGORIES: { value: PaymentMethodCategory; label: string }[] = [
  { value: 'ewallet', label: 'E-wallet' },
  { value: 'bank', label: 'Online bank' },
]

export function isPaymentMethodCategory(value: unknown): value is PaymentMethodCategory {
  return value === 'ewallet' || value === 'bank'
}

export function paymentMethodCategoryLabel(category: string): string {
  return PAYMENT_METHOD_CATEGORIES.find((c) => c.value === category)?.label ?? category
}

export const QR_ACCEPT = 'image/png,image/jpeg,image/webp'
export const MAX_QR_BYTES = 5 * 1024 * 1024
export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024

export type PaymentMethod = {
  id: string
  category: PaymentMethodCategory
  label: string
  accountName: string
  accountNumber: string
}

// Objects are namespaced by owner id, matching the `attachments` bucket's
// storage policies (first folder segment must equal auth.uid()).
export function buildPaymentMethodQrPath(userId: string, name: string): string {
  const unique = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const ext = name.includes('.') ? name.split('.').pop()!.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() : 'png'
  return `${userId}/payment_method/${unique}.${ext}`
}

export function buildPaymentClaimScreenshotPath(userId: string, invoiceId: string, name: string): string {
  const unique = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const ext = name.includes('.') ? name.split('.').pop()!.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() : 'jpg'
  return `${userId}/payment_claim/${invoiceId}/${unique}.${ext}`
}

// Turns the errors the claim RPCs and the dedupe index raise into one readable
// sentence. The codes are set by the raises in
// supabase/migrations/20261203120000_claim_review.sql; anything else is a real
// failure and should not leak Postgres wording to the user.
export function claimError(error: { code?: string | null; message?: string | null }): string {
  switch (error.code) {
    case '28000':
      return 'Your session expired — sign in again.'
    case 'P0001':
      return 'That payment was already reviewed.'
    case 'P0002':
      return 'That payment could not be found.'
    case 'P0003':
      return 'You cannot record a payment against a void invoice.'
    case '23505':
      return 'That payment was already submitted — we\'ll review it.'
    default:
      return 'Something went wrong — please try again.'
  }
}
