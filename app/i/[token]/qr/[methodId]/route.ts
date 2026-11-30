import { logError } from '@/lib/log'
import { createAdminClient } from '@/lib/supabase/admin'
import { ATTACHMENT_BUCKET } from '@/lib/attachments'
import { isUuid } from '@/lib/validation'

export const dynamic = 'force-dynamic'

// Signs a short-lived URL for a payment method's QR code, reachable by anyone
// holding the invoice's share token — same trust boundary as the invoice
// itself. The service role is required here since there is no signed-in user.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string; methodId: string }> },
) {
  const { token, methodId } = await params
  if (!isUuid(token) || !isUuid(methodId)) return new Response('Not found', { status: 404 })

  const admin = createAdminClient()

  const { data: invoice } = await admin.from('invoices').select('user_id').eq('public_token', token).maybeSingle()
  if (!invoice) return new Response('Not found', { status: 404 })

  const { data: method } = await admin
    .from('payment_methods')
    .select('qr_code_path')
    .eq('id', methodId)
    .eq('user_id', invoice.user_id)
    .is('archived_at', null)
    .maybeSingle()
  if (!method) return new Response('Not found', { status: 404 })

  const { data: signed, error } = await admin.storage.from(ATTACHMENT_BUCKET).createSignedUrl(method.qr_code_path, 60)

  if (error || !signed) {
    logError('sign public payment method qr failed', { error })
    return new Response('Could not open that image — please try again.', { status: 500 })
  }

  return Response.redirect(signed.signedUrl, 302)
}
