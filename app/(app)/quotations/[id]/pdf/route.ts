import { createClient } from '@/lib/supabase/server'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { buildQuotationPdf } from '@/lib/quotation-pdf'
import { isUuid } from '@/lib/validation'

export const dynamic = 'force-dynamic'

// Owner-only PDF download — quotations have no public link, so this route
// sits behind the normal session + RLS like every other app page.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return new Response('Not found', { status: 404 })

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!claimsData?.claims || !userId) return new Response('Not found', { status: 404 })

  const quote = await fetchQuotationSnapshot(supabase, id, userId)
  if (!quote) return new Response('Not found', { status: 404 })

  const pdf = await buildQuotationPdf(quote)

  return new Response(Buffer.from(pdf) as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${quote.number}.pdf"`,
      'Cache-Control': 'no-store',
    },
  })
}
