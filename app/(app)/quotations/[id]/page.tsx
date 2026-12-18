import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { CountUpValue } from '@/components/ui/count-up'
import { QuotationDocument } from '@/components/quotation-document'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { formatDate, formatDateTime, money } from '@/lib/format'
import { convertAmount, homeCurrency } from '@/lib/fx'
import { normalizeCurrency } from '@/lib/currency'
import { btnDanger, btnGhost, btnMango, btnPrimary, btnSecondary, card, focus } from '@/lib/ui'
import { convertQuotationToInvoice, deleteQuotation, sendQuotation, setQuotationStatus } from '../actions'
import { createRecurringFromQuotation } from '../../invoices/recurring/actions'
import { isUuid } from '@/lib/validation'

export const metadata: Metadata = {
  title: 'Quotation · WorkSprout',
}

export default async function QuotationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!claimsData?.claims || !userId) redirect('/login')

  const quote = await fetchQuotationSnapshot(supabase, id, userId)
  if (!quote) notFound()

  const canEdit = quote.status === 'draft' || quote.status === 'sent'
  const isDraft = quote.status === 'draft'
  const isSent = quote.status === 'sent'
  const hasEmail = Boolean(quote.client?.email)

  // Home-currency equivalent for foreign-currency quotes — same rule as the
  // invoice page: only when currencies differ and a rate exists.
  const home = await homeCurrency(supabase, userId)
  const docCurrency = normalizeCurrency(quote.currency)
  const totalHome =
    home !== docCurrency ? await convertAmount(supabase, quote.total, docCurrency, home) : null

  return (
    <>
      <PageHeader
        back={<BackLink href="/quotations" label="Quotations" />}
        title={quote.number}
        description={
          quote.client?.name ? (
            quote.clientId ? (
              <Link href={`/clients/${quote.clientId}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
                {quote.client.name}
              </Link>
            ) : (
              quote.client.name
            )
          ) : undefined
        }
      >
        {canEdit && (
          <Link href={`/quotations/${id}/edit`} className={`${btnSecondary} ${focus}`}>
            Edit
          </Link>
        )}
        {isDraft && hasEmail && (
          <ConfirmAction
            action={sendQuotation}
            id={id}
            tone="confirm"
            title="Send quotation?"
            confirmLabel="Send quotation"
            message={`Email quotation ${quote.number} to ${quote.client?.email}? A PDF copy is attached — it can't be unsent.`}
            pendingText="Sending…"
            className={`${btnPrimary} ${focus}`}
          >
            Send Quotation
          </ConfirmAction>
        )}
        {isDraft && !hasEmail && (
          <ConfirmAction
            action={setQuotationStatus}
            id={id}
            extra={{ status: 'sent' }}
            tone="confirm"
            title="Mark as sent?"
            confirmLabel="Mark sent"
            message="Record that you sent this quotation to the client — you'll mark their answer yourself once they reply."
            className={`${btnPrimary} ${focus}`}
          >
            Mark as Sent
          </ConfirmAction>
        )}
        <a href={`/quotations/${id}/pdf`} className={`${btnSecondary} ${focus}`}>
          Download PDF
        </a>
      </PageHeader>

      {isSent && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-mango/40 bg-mango-wash px-4 py-3">
          <p className="min-w-0 flex-1 text-sm font-medium text-mango-deep">
            Waiting on {quote.client?.name ?? 'the client'}&rsquo;s answer.
            {quote.sentAt ? ` Sent ${formatDateTime(quote.sentAt)}.` : ''}
          </p>
          {hasEmail && (
            <ConfirmAction
              action={sendQuotation}
              id={id}
              tone="confirm"
              title="Resend quotation?"
              confirmLabel="Resend"
              message={`Email quotation ${quote.number} to ${quote.client?.email} again? A fresh PDF copy is attached.`}
              pendingText="Sending…"
              className={`${btnSecondary} px-3! py-1.5! text-xs`}
            >
              Resend
            </ConfirmAction>
          )}
          <ConfirmAction
            action={setQuotationStatus}
            id={id}
            extra={{ status: 'accepted' }}
            tone="confirm"
            title="Mark as accepted?"
            confirmLabel="Mark accepted"
            message="Record that the client accepted this quotation. You can then convert it into an invoice draft."
            className={`${btnMango} px-3! py-1.5! text-xs`}
          >
            Mark Accepted
          </ConfirmAction>
          <ConfirmAction
            action={setQuotationStatus}
            id={id}
            extra={{ status: 'declined' }}
            tone="confirm"
            title="Mark as declined?"
            confirmLabel="Mark declined"
            message="Record that the client declined this quotation. It stays in your list as a record, but it can no longer be converted to an invoice — only do this when they're sure."
            className={`${btnGhost} px-3! py-1.5! text-xs text-danger hover:bg-danger-wash`}
          >
            Mark Declined
          </ConfirmAction>
        </div>
      )}
      {quote.status === 'accepted' && !quote.invoiceId && (
        <p className="mb-6 rounded-lg border border-sprout/40 bg-sprout-wash px-4 py-3 text-sm font-medium text-sprout-deep">
          This quotation was accepted — convert it to an invoice draft when you&rsquo;re ready.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <QuotationDocument quote={quote} />

        <aside className="space-y-6 print:hidden">
          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-2">Total</dt>
                <dd className="tabular-nums">
                  <CountUpValue value={money(quote.total, quote.currency)} />
                </dd>
              </div>
              {quote.validUntil && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">Valid until</dt>
                  <dd className="tabular-nums">{formatDate(quote.validUntil)}</dd>
                </div>
              )}
            </dl>
            {totalHome !== null && (
              <p className="mt-2 text-xs text-ink-3">
                ≈ <CountUpValue value={money(totalHome, home)} /> in {home}
              </p>
            )}
            {quote.status === 'sent' && quote.sentAt && (
              <p className="mt-3 border-t border-line pt-3 text-xs text-ink-3">
                Marked sent {formatDateTime(quote.sentAt)}
              </p>
            )}
            {(quote.status === 'accepted' || quote.status === 'declined' || quote.status === 'converted') &&
              quote.respondedAt && (
                <p className="mt-3 border-t border-line pt-3 text-xs text-ink-3">
                  Marked {quote.status === 'converted' ? 'accepted' : quote.status} {formatDateTime(quote.respondedAt)}
                </p>
              )}
          </section>

          {(quote.clientId || quote.projectId) && (
            <section className={`${card} p-5`}>
              <h2 className="text-sm font-semibold text-ink-2">Linked records</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {quote.clientId && (
                  <li>
                    <Link href={`/clients/${quote.clientId}`} className={`font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}>
                      {quote.client?.name ?? 'Client'} →
                    </Link>
                  </li>
                )}
                {quote.projectId && (
                  <li>
                    <Link href={`/projects/${quote.projectId}`} className={`font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}>
                      {quote.projectName ?? 'Project'} →
                    </Link>
                  </li>
                )}
                {quote.invoiceId && (
                  <li>
                    <Link href={`/invoices/${quote.invoiceId}`} className={`font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}>
                      Invoice →
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Actions</h2>
            <div className="mt-3 flex flex-col gap-2">
              {(quote.status === 'accepted' || quote.status === 'converted') && (
                <ConfirmAction
                  action={createRecurringFromQuotation}
                  id={id}
                  tone="confirm"
                  title="Make this recurring?"
                  confirmLabel="Create template"
                  message={`Create a monthly recurring template from ${quote.number}'s lines? It first drafts tomorrow, then each month — edit or pause it under Invoices → Recurring.`}
                  className={`${btnSecondary} w-full justify-center ${focus}`}
                >
                  Make recurring
                </ConfirmAction>
              )}
              {quote.status === 'accepted' && !quote.invoiceId && (
                <ConfirmAction
                  action={convertQuotationToInvoice}
                  id={id}
                  tone="confirm"
                  title="Convert to invoice?"
                  confirmLabel="Create invoice draft"
                  message="An invoice draft is created with the same client, lines, taxes, and notes — you review and send it from Invoices. This can't be undone, but the draft can be deleted there."
                  className={`${btnPrimary} w-full justify-center ${focus}`}
                >
                  Convert to invoice
                </ConfirmAction>
              )}
              {isDraft && (
                <ConfirmAction
                  action={deleteQuotation}
                  id={id}
                  message="Delete this draft quotation? It was never sent, so the client sees no change — this can't be undone."
                  className={`${btnDanger} w-full justify-center`}
                >
                  Delete draft
                </ConfirmAction>
              )}
              {!isDraft && quote.status !== 'converted' && (
                <ConfirmAction
                  action={deleteQuotation}
                  id={id}
                  message="Delete this quotation? It's removed from your list and can't be recovered — only do this for mistakes; declined quotes are usually worth keeping as a record."
                  className={`${btnGhost} w-full justify-center text-danger hover:bg-danger-wash`}
                >
                  Delete Quotation
                </ConfirmAction>
              )}
            </div>
          </section>
        </aside>
      </div>
    </>
  )
}
