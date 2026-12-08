// Quotations are proposals, not transactions: a document the freelancer sends
// and tracks through draft → sent → accepted/declined → converted. Everything
// the document needs travels on one `quotations` row — items and taxes are
// jsonb arrays in the same shapes invoice_items / invoices.taxes use, so
// converting a quote into an invoice draft is a straight copy.
//
// `fetchQuotationSnapshot` is the only read path — RLS keeps it scoped to the
// signed-in owner.

import type { SupabaseClient } from '@supabase/supabase-js'
import { coerceTaxes, round2, type Tax } from '@/lib/tax'
import { normalizeCurrency } from '@/lib/currency'
import { rateInclusions } from '@/lib/service-rates'

function num(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export type QuotationItem = {
  description: string
  quantity: number
  unit_rate: number
  amount: number
  inclusions: string[]
}

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'converted'

export type QuotationParty = {
  name: string
  company: string | null
  email: string | null
  address: string | null
  taxId: string | null
}

export type QuotationBusiness = {
  name: string
  address: string | null
  phone: string | null
  email: string | null
}

export type QuotationSnapshot = {
  id: string
  number: string
  status: QuotationStatus
  issueDate: string
  validUntil: string | null
  currency: string
  projectName: string | null
  notes: string | null
  terms: string | null
  items: QuotationItem[]
  taxes: Tax[]
  subtotal: number
  taxAmount: number
  total: number
  sentAt: string | null
  respondedAt: string | null
  invoiceId: string | null
  client: QuotationParty | null
  business: QuotationBusiness
  // Owner-side snapshots only — used to link back to client/project pages.
  clientId?: string | null
  projectId?: string | null
}

function coerceItems(value: unknown): QuotationItem[] {
  if (!Array.isArray(value)) return []
  const items: QuotationItem[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const description = str(r.description)
    const quantity = num(r.quantity)
    const unitRate = num(r.unit_rate)
    if (!description || quantity <= 0 || unitRate <= 0) continue
    items.push({
      description,
      quantity,
      unit_rate: unitRate,
      amount: num(r.amount) || round2(quantity * unitRate),
      inclusions: rateInclusions(r.inclusions),
    })
    if (items.length >= 100) break
  }
  return items
}

function businessFrom(row: Record<string, unknown> | null): QuotationBusiness {
  return {
    name: str(row?.business_name) ?? str(row?.full_name) ?? 'WorkSprout',
    address: str(row?.business_address),
    phone: str(row?.business_phone),
    email: str(row?.email),
  }
}

function partyFrom(row: Record<string, unknown> | null): QuotationParty | null {
  if (!row) return null
  const name = str(row.name)
  if (!name) return null
  return {
    name,
    company: str(row.company),
    email: str(row.email),
    address: str(row.address),
    taxId: str(row.tax_id),
  }
}

type QuotationRow = {
  id: string
  client_id: string
  project_id: string | null
  number: string
  status: string
  issue_date: string
  valid_until: string | null
  currency: string | null
  items: unknown
  taxes: unknown
  subtotal: unknown
  tax_amount: unknown
  total: unknown
  notes: string | null
  terms: string | null
  sent_at: string | null
  responded_at: string | null
  invoice_id: string | null
  project: { name: string } | null
}

function snapshotBase(row: QuotationRow): Omit<QuotationSnapshot, 'client' | 'business' | 'clientId' | 'projectId'> {
  return {
    id: row.id,
    number: row.number,
    status: (['draft', 'sent', 'accepted', 'declined', 'converted'].includes(row.status)
      ? row.status
      : 'draft') as QuotationStatus,
    issueDate: row.issue_date,
    validUntil: row.valid_until,
    currency: normalizeCurrency(row.currency),
    projectName: row.project?.name ?? null,
    notes: row.notes,
    terms: row.terms,
    items: coerceItems(row.items),
    taxes: coerceTaxes(row.taxes),
    subtotal: num(row.subtotal),
    taxAmount: num(row.tax_amount),
    total: num(row.total),
    sentAt: row.sent_at,
    respondedAt: row.responded_at,
    invoiceId: row.invoice_id,
  }
}

// Owner-side read. RLS keeps this scoped to the signed-in user.
export async function fetchQuotationSnapshot(
  db: SupabaseClient,
  id: string,
  userId: string,
): Promise<QuotationSnapshot | null> {
  const { data: raw } = await db
    .from('quotations')
    .select('*, project:projects(name)')
    .eq('id', id)
    .maybeSingle()
  const row = raw as unknown as QuotationRow | null
  if (!row) return null

  const [clientRes, profileRes] = await Promise.all([
    db
      .from('clients')
      .select('name, company, email, address, tax_id')
      .eq('id', row.client_id)
      .maybeSingle(),
    db
      .from('profiles')
      .select('business_name, full_name, business_address, business_phone, email')
      .eq('id', userId)
      .maybeSingle(),
  ])

  return {
    ...snapshotBase(row),
    client: partyFrom(clientRes.data as Record<string, unknown> | null),
    business: businessFrom(profileRes.data as Record<string, unknown> | null),
    clientId: row.client_id,
    projectId: row.project_id,
  }
}
