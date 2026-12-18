import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/ui/page-header'
import { BackLink } from '@/components/ui/back-link'
import { ConfirmAction } from '@/components/ui/confirm-action'
import { CountUpValue } from '@/components/ui/count-up'
import { PrintButton } from '@/components/ui/print-button'
import { InvoiceDocument } from '@/components/invoice-document'
import { InvoiceShareLink } from './share-link'
import { AttachmentSection } from '@/components/attachments/attachment-section'
import { PaymentForm } from './payment-form'
import { PaymentEditDialog } from './payment-edit-dialog'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatDate, formatDateTime, formatPercent, manilaToday, money } from '@/lib/format'
import { fetchInvoiceSnapshot } from '@/lib/invoice'
import { siteUrl } from '@/lib/site'
import { extractLateFee, round2 } from '@/lib/tax'
import { convertAmount, homeCurrency } from '@/lib/fx'
import { normalizeCurrency } from '@/lib/currency'
import { decryptField } from '@/lib/field-crypto'
import { paymentMethodCategoryLabel } from '@/lib/payment-methods'
import type { Attachment } from '@/lib/attachments'
import { btnDanger, btnGhost, btnMango, btnPrimary, btnSecondary, card, focus } from '@/lib/ui'
import {
  applyInvoiceLateFee,
  confirmPaymentClaim,
  deleteInvoice,
  deletePayment,
  markInvoiceSent,
  rejectPaymentClaim,
  removeInvoiceLateFee,
  sendInvoice,
  voidInvoice,
} from '../actions'
import { createRecurringFromInvoice } from '../recurring/actions'
import { display } from '@/lib/fonts'

export const metadata: Metadata = {
  title: 'Invoice · WorkSprout',
}

type PaymentRow = {
  id: string
  amount: number | string
  paid_at: string
  method: string | null
  note: string | null
  currency: string | null
  paid_amount: number | string | null
  amount_home: number | string | null
  home_currency: string | null
}

type ClaimRow = {
  id: string
  sender_account_name: string
  sender_account_number: string
  reference_number: string
  amount: number | string
  currency: string | null
  status: string
  created_at: string
  payment_method: { category: string; label: string } | { category: string; label: string }[] | null
}

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) redirect('/login')

  const invoice = await fetchInvoiceSnapshot(supabase, id, userId)
  if (!invoice) notFound()

  const [{ data: paymentsData }, { data: attachmentsData }, { data: claimsRows }, { data: profile }, { data: tokenRow }, base] =
    await Promise.all([
      supabase
        .from('payments')
        .select('id, amount, paid_at, method, note, currency, paid_amount, amount_home, home_currency')
        .eq('invoice_id', id)
        .order('paid_at', { ascending: false }),
      supabase
        .from('attachments')
        .select('id, name, path, mime_type, size_bytes, created_at')
        .eq('invoice_id', id)
        .order('created_at', { ascending: false }),
      supabase
        .from('payment_claims')
        .select(
          'id, sender_account_name, sender_account_number, reference_number, amount, currency, status, created_at, payment_method:payment_methods(category, label)',
        )
        .eq('invoice_id', id)
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('taxes').eq('id', userId).maybeSingle(),
      supabase.from('invoices').select('public_token, kind').eq('id', id).eq('user_id', userId).maybeSingle(),
      siteUrl(),
    ])
  const payments = (paymentsData ?? []) as PaymentRow[]
  const attachments = (attachmentsData ?? []) as Attachment[]
  const claims = (claimsRows ?? []) as unknown as ClaimRow[]
  const shareUrl = tokenRow?.public_token && base ? `${base}/i/${tokenRow.public_token}` : null

  // Home-currency equivalents so a foreign-currency invoice still shows what
  // it's worth to the freelancer. Shown only when the currencies differ and a
  // rate exists — same-currency or unrated pairs render nothing extra.
  const home = await homeCurrency(supabase, userId)
  const docCurrency = normalizeCurrency(invoice.currency)
  const [totalHome, balanceHome] =
    home !== docCurrency
      ? await Promise.all([
          convertAmount(supabase, invoice.total, docCurrency, home),
          convertAmount(supabase, invoice.balance, docCurrency, home),
        ])
      : [null, null]

  const canVoid = invoice.baseStatus !== 'void' && invoice.status !== 'paid'
  const hasEmail = Boolean(invoice.client?.email)
  const appliedLateFee = extractLateFee(invoice.taxes)
  const profileLateFee = extractLateFee(profile?.taxes)
  const isOverdue =
    invoice.baseStatus === 'sent' &&
    Boolean(invoice.dueDate) &&
    invoice.dueDate! < manilaToday() &&
    invoice.balance > 0

  return (
    <>
      <PageHeader
        back={<BackLink href="/invoices" label="Invoices" />}
        title={
          <span className="inline-flex items-center gap-2.5">
            {invoice.number}
            {tokenRow?.kind === 'downpayment' && (
              <span className="rounded-chip border border-mango/30 bg-mango-wash px-2 py-0.5 align-middle text-xs font-semibold text-mango-deep">
                Down payment
              </span>
            )}
          </span>
        }
        description={
          invoice.client?.name ? (
            invoice.clientId ? (
              <Link href={`/clients/${invoice.clientId}`} className="font-medium text-sprout-deep underline-offset-2 hover:underline">
                {invoice.client.name}
              </Link>
            ) : (
              invoice.client.name
            )
          ) : undefined
        }
      >
        <PrintButton />
        {invoice.baseStatus === 'draft' && (
          <Link href={`/invoices/${id}/edit`} className={`${btnSecondary} ${focus} print:hidden`}>
            Edit
          </Link>
        )}
        {invoice.status !== 'void' && hasEmail ? (
          <ConfirmAction
            action={sendInvoice}
            id={id}
            title="Send invoice?"
            tone="confirm"
            message={`Email invoice ${invoice.number} to ${invoice.client?.email}? It can't be unsent.`}
            pendingText="Sending…"
            className={`${btnPrimary} print:hidden`}
            okClassName="rounded-chip border border-sprout/25 bg-sprout-wash px-2.5 py-1 text-xs font-semibold text-sprout-deep"
            floatingFeedback
          >
            Send invoice
          </ConfirmAction>
        ) : (
          invoice.baseStatus === 'draft' && (
            <ConfirmAction
              action={markInvoiceSent}
              id={id}
              title="Mark as sent?"
              tone="confirm"
              message={`Mark invoice ${invoice.number} as sent? It will count as outstanding and start payment reminders.`}
              pendingText="Saving…"
              className={`${btnPrimary} print:hidden`}
              okClassName="rounded-chip border border-sprout/25 bg-sprout-wash px-2.5 py-1 text-xs font-semibold text-sprout-deep"
              floatingFeedback
            >
              Mark as sent
            </ConfirmAction>
          )
        )}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <InvoiceDocument invoice={invoice} />

        <aside className="space-y-6 print:hidden">
          {(invoice.clientId || invoice.projectId) && (
            <section className={`${card} p-5`}>
              <h2 className="text-sm font-semibold text-ink-2">Linked records</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {invoice.clientId && (
                  <li>
                    <Link href={`/clients/${invoice.clientId}`} className={`font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}>
                      {invoice.client?.name ?? 'Client'} →
                    </Link>
                  </li>
                )}
                {invoice.projectId && (
                  <li>
                    <Link href={`/projects/${invoice.projectId}`} className={`font-medium text-sprout-deep underline-offset-2 hover:underline ${focus}`}>
                      {invoice.projectName ?? 'Project'} →
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-2">Total</dt>
                <dd className="tabular-nums">
                  <CountUpValue value={money(invoice.total, invoice.currency)} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">Paid</dt>
                <dd className="tabular-nums text-sprout-deep">
                  <CountUpValue value={money(invoice.amountPaid, invoice.currency)} />
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-bold">
                <dt>Balance</dt>
                <dd className={`${display.className} tabular-nums`}>
                  <CountUpValue value={money(invoice.balance, invoice.currency)} />
                </dd>
              </div>
            </dl>
            {totalHome !== null && balanceHome !== null && (
              <p className="mt-2 text-xs text-ink-3">
                ≈ <CountUpValue value={money(totalHome, home)} /> total ·{' '}
                <CountUpValue value={money(balanceHome, home)} /> balance in {home}
              </p>
            )}
            {invoice.sentAt && (
              <p className="mt-3 border-t border-line pt-3 text-xs text-ink-3">
                Last sent {formatDateTime(invoice.sentAt)}
              </p>
            )}
          </section>

          {(appliedLateFee || (isOverdue && profileLateFee)) &&
            invoice.status !== 'void' &&
            invoice.status !== 'paid' && (
              <section className={`${card} ${appliedLateFee ? '' : 'border-mango/50'} p-5`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-ink-2">Late fee</h2>
                  {appliedLateFee && (
                    <span className="rounded-chip bg-mango-wash px-2 py-0.5 text-meta font-semibold text-mango-deep">
                      Applied
                    </span>
                  )}
                </div>
                {appliedLateFee ? (
                  <>
                    <p className="mt-2 text-xs text-ink-2">
                      {appliedLateFee.label} ({formatPercent(appliedLateFee.rate)}) is included in this invoice&rsquo;s total.
                    </p>
                    <div className="mt-3">
                      <ConfirmAction
                        action={removeInvoiceLateFee}
                        id={id}
                        message={`Remove ${appliedLateFee.label} (${formatPercent(appliedLateFee.rate)}) from invoice ${invoice.number}? The late fee stops applying and the total drops.`}
                        className={`${btnSecondary} px-3! py-1.5! text-xs`}
                      >
                        Remove late fee
                      </ConfirmAction>
                    </div>
                  </>
                ) : (
                  profileLateFee && (
                    <>
                      <p className="mt-2 text-xs text-ink-2">
                        This invoice is past its due date. Apply your optional {profileLateFee.label} (
                        {formatPercent(profileLateFee.rate)} · +{money(round2((invoice.subtotal * profileLateFee.rate) / 100), invoice.currency)})?
                      </p>
                      <div className="mt-3">
                        <ConfirmAction
                          action={applyInvoiceLateFee}
                          id={id}
                          tone="confirm"
                          message={`Apply ${profileLateFee.label} (${formatPercent(profileLateFee.rate)}) to invoice ${invoice.number}? A late fee line is added and the total increases.`}
                          className={`${btnMango} px-3! py-1.5! text-xs`}
                        >
                          Apply late fee
                        </ConfirmAction>
                      </div>
                    </>
                  )
                )}
              </section>
            )}

          {claims.length > 0 && (
            <section className={`${card} p-5`}>
              <h2 className="text-sm font-semibold text-ink-2">Payment claims</h2>
              <p className="mt-1 text-xs text-ink-3">Submitted by the client from this invoice&rsquo;s QR payment form.</p>
              <ul className="mt-3 divide-y divide-line">
                {claims.map((c) => {
                  const method = Array.isArray(c.payment_method) ? c.payment_method[0] : c.payment_method
                  return (
                    <li key={c.id} className="space-y-2 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold tabular-nums">
                            {money(c.amount, c.currency ?? invoice.currency)}
                            {c.currency && c.currency !== invoice.currency && (
                              <span className="ml-1 text-xs font-normal text-ink-3">
                                converted to {invoice.currency} on confirm
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-ink-3">
                            {formatDate(c.created_at)}
                            {method ? ` · ${paymentMethodCategoryLabel(method.category)} · ${method.label}` : ''}
                          </p>
                        </div>
                        <StatusBadge status={c.status} />
                      </div>
                      <dl className="space-y-0.5 text-xs text-ink-2">
                        <div>
                          From {c.sender_account_name} · {decryptField(c.sender_account_number) ?? c.sender_account_number}
                        </div>
                        <div>Ref: {c.reference_number}</div>
                      </dl>
                      <a
                        href={`/payment-claims/${c.id}/screenshot`}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-block text-xs font-medium text-sprout-deep hover:underline ${focus}`}
                      >
                        View screenshot
                      </a>
                      {c.status === 'pending' && (
                        <div className="flex gap-2 pt-1">
                          <ConfirmAction
                            action={confirmPaymentClaim}
                            id={c.id}
                            tone="confirm"
                            message={`Confirm this ${money(c.amount, c.currency ?? invoice.currency)} payment? It will be converted and recorded against this invoice.`}
                            className={`${btnPrimary} px-2.5! py-1.5! text-xs`}
                          >
                            Confirm
                          </ConfirmAction>
                          <ConfirmAction
                            action={rejectPaymentClaim}
                            id={c.id}
                            message="Reject this payment claim? It's dismissed and won't count toward this invoice."
                            className={`${btnGhost} px-2.5! py-1.5! text-xs text-danger hover:bg-danger-wash`}
                          >
                            Reject
                          </ConfirmAction>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Payments</h2>
            {payments.length === 0 ? (
              <p className="mt-2 text-sm text-ink-2">No payments recorded yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="text-sm">
                      <p className="font-semibold tabular-nums">{money(p.amount, invoice.currency)}</p>
                      {p.currency && p.paid_amount != null && (
                        <p className="text-xs text-ink-3">
                          {money(p.paid_amount, p.currency)} paid → {money(p.amount, invoice.currency)}
                        </p>
                      )}
                      {p.amount_home != null && p.home_currency && (
                        <p className="text-xs text-ink-3">
                          ≈ {money(p.amount_home, p.home_currency)} in {p.home_currency}
                        </p>
                      )}
                      <p className="text-xs text-ink-3">
                        {formatDate(p.paid_at)}
                        {p.method ? ` · ${p.method}` : ''}
                      </p>
                      {p.note && <p className="text-xs text-ink-3">{p.note}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <PaymentEditDialog
                        invoiceId={id}
                        invoiceCurrency={invoice.currency}
                        payment={{ id: p.id, amount: p.amount, paid_at: p.paid_at, method: p.method, note: p.note }}
                      />
                      <ConfirmAction
                        action={deletePayment}
                        id={p.id}
                        extra={{ invoice_id: id }}
                        message="Remove this payment? The invoice balance goes back up by this amount."
                        className={`${btnGhost} px-2.5! py-1.5! text-xs text-danger hover:bg-danger-wash`}
                      >
                        Remove
                      </ConfirmAction>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {invoice.status !== 'void' && (
              <div className="mt-4 border-t border-line pt-4">
                <PaymentForm invoiceId={id} invoiceCurrency={invoice.currency} balance={invoice.balance} />
              </div>
            )}
          </section>

          <AttachmentSection
            title="Receipts & files"
            description="Attach expense receipts or supporting documents to this invoice."
            parentType="invoice"
            parentId={id}
            attachments={attachments}
            emptyText="No receipts attached yet."
          />

          {shareUrl && invoice.status !== 'void' && (
            <section className={`${card} p-5`}>
              <h2 className="text-sm font-semibold text-ink-2">Client payment link</h2>
              <p className="mt-1 text-xs text-ink-3">
                Anyone with this link can view the invoice and pay. Rotate it if it may have leaked.
              </p>
              <InvoiceShareLink id={id} url={shareUrl} />
            </section>
          )}

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-ink-2">Actions</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {invoice.status !== 'void' && (
                <ConfirmAction
                  action={createRecurringFromInvoice}
                  id={id}
                  tone="confirm"
                  title="Make this recurring?"
                  confirmLabel="Create template"
                  message={`Create a monthly recurring template from ${invoice.number}'s lines? It first drafts on tomorrow's date, then each month — edit or pause it under Invoices → Recurring.`}
                  className={btnSecondary}
                >
                  Make recurring
                </ConfirmAction>
              )}
              {canVoid && (
                <ConfirmAction
                  action={voidInvoice}
                  id={id}
                  message="Void this invoice? It's cancelled for good and can't be reused — its tracked time becomes billable again."
                  className={btnDanger}
                >
                  Void invoice
                </ConfirmAction>
              )}
              {invoice.baseStatus === 'draft' && (
                <ConfirmAction
                  action={deleteInvoice}
                  id={id}
                  message="Delete this draft invoice? It was never sent, so the client sees no change — this can't be undone."
                  className={btnDanger}
                >
                  Delete draft
                </ConfirmAction>
              )}
            </div>
          </section>
        </aside>
      </div>
    </>
  )
}
