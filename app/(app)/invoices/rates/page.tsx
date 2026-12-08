import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { deleteServiceRate } from './actions'
import { extraRevisionUnitRate, rateInclusions } from '@/lib/service-rates'
import { formatDate, money } from '@/lib/format'
import { btnPrimary, btnSecondary, btnGhost, card, focus, rowHover, tableHead, th } from '@/lib/ui'

export const metadata: Metadata = {
  title: 'Rate card · WorkSprout',
}

type RateRow = {
  id: string
  name: string
  unit: string
  unit_rate: number | string
  currency: string | null
  inclusions?: unknown
  revisions_included?: number | null
  extra_revision_rate?: number | string | null
  created_at: string
}

export default async function RatesPage() {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const { data: ratesRes } = await supabase
    .from('service_rates')
    .select('id, name, unit, unit_rate, currency, inclusions, revisions_included, extra_revision_rate, created_at')
    .order('created_at', { ascending: true })
  const rates = (ratesRes ?? []) as RateRow[]

  return (
    <>
      <PageHeader
        eyebrow="Invoicing"
        title="Rate card"
        description="Your go-to services and prices. Pick them straight into an invoice instead of retyping."
      >
        <Link href="/invoices" className={`${btnSecondary} ${focus}`}>
          Invoices
        </Link>
        <Link href="/invoices/rates/new" className={`${btnPrimary} ${focus}`}>
          Add rate
        </Link>
      </PageHeader>

      {rates.length === 0 ? (
        <EmptyState
          title="No rates yet"
          description="Save the services you bill most — a website build, a monthly retainer, a revision round — and add them to invoices in one click."
          actionHref="/invoices/rates/new"
          actionLabel="Add your first rate"
        />
      ) : (
        <div className={`${card} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className={th}>Service</th>
                  <th className={th}>Per</th>
                  <th className={`${th} text-right`}>Rate</th>
                  <th className={th}>Added</th>
                  <th className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rates.map((rate) => (
                  <tr key={rate.id} className={rowHover}>
                    <td className="px-5 py-3.5 font-medium text-ink">
                      {rate.name}
                      {rateInclusions(rate.inclusions).length > 0 && (
                        <p className="mt-0.5 text-xs font-normal text-ink-3">
                          Includes: {rateInclusions(rate.inclusions).slice(0, 3).join(', ')}
                          {rateInclusions(rate.inclusions).length > 3
                            ? ` +${rateInclusions(rate.inclusions).length - 3} more`
                            : ''}
                        </p>
                      )}
                      {rate.revisions_included != null && (
                        <p className="mt-0.5 text-xs font-normal text-ink-3">
                          {rate.revisions_included} revision{rate.revisions_included === 1 ? '' : 's'} included
                          {extraRevisionUnitRate(rate) != null &&
                            ` · ${money(extraRevisionUnitRate(rate), rate.currency ?? 'PHP')} per extra`}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-ink-2">{rate.unit}</td>
                    <td className="px-5 py-3.5 text-right font-medium tabular-nums">
                      {money(rate.unit_rate, rate.currency ?? 'PHP')}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-ink-2">
                      {formatDate(rate.created_at)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <span className="flex items-center justify-end gap-1">
                        <Link
                          href={`/invoices/rates/${rate.id}/edit`}
                          className={`${btnGhost} px-2.5! py-1.5! text-xs`}
                        >
                          Edit
                        </Link>
                        <ConfirmAction
                          action={deleteServiceRate}
                          id={rate.id}
                          tone="confirm"
                          message={`Delete the "${rate.name}" rate? It only removes it from your rate card — invoices already sent keep their amounts.`}
                          className={`${btnGhost} px-2.5! py-1.5! text-xs text-danger hover:bg-danger-wash`}
                        >
                          Delete
                        </ConfirmAction>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
