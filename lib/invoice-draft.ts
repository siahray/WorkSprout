// The one place an invoice row + its lines get written. Used by the
// createInvoice server action and by every automation that drafts an invoice
// (weekly unbilled time, project completion, recurring templates), so numbering,
// tax math, and entry linking can never drift between the paths.
//
// `automationPeriod` is the idempotency key: a partial unique index on
// (user_id, automation_period) makes a second invoice for the same period
// impossible, which is what lets a retried cron run safely re-execute.

import type { SupabaseClient } from '@supabase/supabase-js'
import { logError } from '@/lib/log'
import { round2, taxTotal, type Tax } from '@/lib/tax'
import { isCurrency, normalizeCurrency, type Currency } from '@/lib/currency'

export type DraftInvoiceLine = {
  description: string
  quantity: number
  unit_rate: number
}

export type InsertDraftInvoiceInput = {
  userId: string
  clientId: string
  projectId?: string | null
  issueDate: string
  dueDate?: string | null
  notes?: string | null
  taxes: Tax[]
  items: DraftInvoiceLine[]
  // Time entries billed by this invoice; their invoice_id is set afterwards.
  linkedEntryIds?: string[]
  status?: 'draft' | 'sent'
  automationPeriod?: string | null
  // 'downpayment' marks project deposit invoices; the DB enforces one live
  // down payment per project via a partial unique index.
  kind?: 'standard' | 'downpayment'
  // Billing currency. When omitted the client's currency is used, then PHP —
  // so automation paths bill in the client's currency with no extra wiring.
  currency?: string | null
}

export type InsertDraftInvoiceResult =
  | { ok: true; id: string; number: string; duplicate: boolean }
  | { ok: false; error: string }

const NUMBER_ATTEMPTS = 5

export async function insertInvoiceDraft(
  db: SupabaseClient,
  input: InsertDraftInvoiceInput,
): Promise<InsertDraftInvoiceResult> {
  if (input.items.length === 0) return { ok: false, error: 'Add at least one line with an amount.' }

  // Fast path for replays: the period already produced an invoice.
  if (input.automationPeriod) {
    const { data: existing } = await db
      .from('invoices')
      .select('id, number')
      .eq('user_id', input.userId)
      .eq('automation_period', input.automationPeriod)
      .maybeSingle()
    if (existing) {
      return { ok: true, id: existing.id as string, number: existing.number as string, duplicate: true }
    }
  }

  const subtotal = round2(input.items.reduce((sum, i) => sum + round2(i.quantity * i.unit_rate), 0))
  const taxAmount = taxTotal(subtotal, input.taxes)
  const total = round2(subtotal + taxAmount)

  let currency = isCurrency(input.currency) ? (input.currency.toUpperCase() as Currency) : null
  if (!currency) {
    const { data: client } = await db
      .from('clients')
      .select('currency')
      .eq('id', input.clientId)
      .maybeSingle()
    currency = normalizeCurrency(client?.currency)
  }

  // INV-0001 style numbering with collision retry, same as the manual path.
  // Scoped to the user so the service-role automation paths number like the
  // manual path instead of counting every tenant's invoices.
  const { count } = await db
    .from('invoices')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', input.userId)
  const nextNumber = (count ?? 0) + 1
  let invoiceId: string | null = null
  let number = ''

  for (let attempt = 0; attempt < NUMBER_ATTEMPTS && !invoiceId; attempt += 1) {
    const candidate = `INV-${String(nextNumber + attempt).padStart(4, '0')}`
    const { data: invoice, error } = await db
      .from('invoices')
      .insert({
        user_id: input.userId,
        client_id: input.clientId,
        project_id: input.projectId && input.projectId.length ? input.projectId : null,
        number: candidate,
        status: input.status ?? 'draft',
        issue_date: input.issueDate,
        due_date: input.dueDate || null,
        currency,
        taxes: input.taxes,
        subtotal,
        tax_amount: taxAmount,
        total,
        notes: input.notes ?? null,
        automation_period: input.automationPeriod ?? null,
        kind: input.kind ?? 'standard',
      })
      .select('id')
      .single()

    if (error) {
      // The period key fired, not the number: a concurrent automation already
      // created this period's invoice. Report it as a duplicate, not a retry.
      if (error.code === '23505' && input.automationPeriod && error.message.includes('automation_period')) {
        const { data: existing } = await db
          .from('invoices')
          .select('id, number')
          .eq('user_id', input.userId)
          .eq('automation_period', input.automationPeriod)
          .maybeSingle()
        if (existing) {
          return { ok: true, id: existing.id as string, number: existing.number as string, duplicate: true }
        }
      }
      if (error.code === '23505') continue
      logError('insert invoice draft failed', { error })
      return { ok: false, error: 'Could not save the invoice — please try again.' }
    }
    invoiceId = invoice!.id as string
    number = candidate
  }

  if (!invoiceId) {
    return { ok: false, error: 'Could not allocate an invoice number — please try again.' }
  }

  const { error: itemsError } = await db
    .from('invoice_items')
    .insert(input.items.map((item) => ({ ...item, invoice_id: invoiceId })))

  if (itemsError) {
    logError('insert invoice draft items failed', { error: itemsError })
    await db.from('invoices').delete().eq('id', invoiceId)
    return { ok: false, error: 'Could not save the invoice lines — please try again.' }
  }

  const linked = input.linkedEntryIds ?? []
  if (linked.length) {
    const { error: linkError } = await db
      .from('time_entries')
      .update({ invoice_id: invoiceId })
      .in('id', linked)
      .is('invoice_id', null)
    if (linkError) logError('link invoice draft entries failed', { error: linkError })
  }

  return { ok: true, id: invoiceId, number, duplicate: false }
}
