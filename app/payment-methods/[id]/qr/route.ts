import { logError } from '@/lib/log'
import { createClient } from '@/lib/supabase/server'
import { ATTACHMENT_BUCKET } from '@/lib/attachments'
import { isUuid } from '@/lib/validation'

export const dynamic = 'force-dynamic'

// Signs a short-lived URL for the owner's own QR code image. RLS scopes the
// select to payment methods the signed-in user owns.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return new Response('Not found', { status: 404 })

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) return new Response('Unauthorized', { status: 401 })

  const { data: method } = await supabase
    .from('payment_methods')
    .select('qr_code_path')
    .eq('id', id)
    .maybeSingle()
  if (!method) return new Response('Not found', { status: 404 })

  const { data: signed, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(method.qr_code_path, 60)

  if (error || !signed) {
    logError('sign payment method qr failed', { error })
    return new Response('Could not open that image — please try again.', { status: 500 })
  }

  return Response.redirect(signed.signedUrl, 302)
}
