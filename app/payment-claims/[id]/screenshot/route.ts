import { logError } from '@/lib/log'
import { createClient } from '@/lib/supabase/server'
import { ATTACHMENT_BUCKET } from '@/lib/attachments'
import { isUuid } from '@/lib/validation'

export const dynamic = 'force-dynamic'

// Signs a short-lived URL for a payment claim's screenshot. RLS scopes the
// select to claims against the signed-in user's own invoices.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return new Response('Not found', { status: 404 })

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims) return new Response('Unauthorized', { status: 401 })

  const { data: claim } = await supabase
    .from('payment_claims')
    .select('screenshot_path')
    .eq('id', id)
    .maybeSingle()
  if (!claim) return new Response('Not found', { status: 404 })

  const { data: signed, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(claim.screenshot_path, 60)

  if (error || !signed) {
    logError('sign payment claim screenshot failed', { error })
    return new Response('Could not open that image — please try again.', { status: 500 })
  }

  return Response.redirect(signed.signedUrl, 302)
}
