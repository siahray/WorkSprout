'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { logError } from '@/lib/log'
import { coerceTaxes, round2, taxTotal, type Tax } from '@/lib/tax'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { buildQuotationPdf } from '@/lib/quotation-pdf'
import { renderQuotationEmail } from '@/lib/quotation-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { siteUrl } from '@/lib/site'
import { isEmail, isUuid, optionalText, text, type FormState } from '@/lib/validation'
import { rateInclusions } from '@/lib/service-rates'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { featureError, resolvePlan } from '@/lib/plans'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const NUMBER_ATTEMPTS = 5

type QuotationItemInput = {
  description: string
  quantity: number
  unit_rate: number
  inclusions: string[]
}

function parseItems(raw: string): QuotationItemInput[] | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { error: 'The line items could not be read — please try again.' }
  }
  if (!Array.isArray(parsed)) return { error: 'Add at least one line item.' }

  const items: QuotationItemInput[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const description = typeof e.description === 'string' ? e.description.trim().slice(0, 300) : ''
    const quantity = Number(e.quantity)
    const unitRate = Number(e.unit_rate)
    if (!description) continue
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
      return { error: 'Every line needs a quantity above zero.' }
    }
    if (!Number.isFinite(unitRate) || unitRate < 0 || unitRate > 999999999) {
      return { error: 'Every line needs a valid rate.' }
    }
    items.push({
      description,
      quantity: round2(quantity),
      unit_rate: round2(unitRate),
      inclusions: rateInclusions(e.inclusions),
    })
    if (items.length > 100) return { error: 'Keep the quotation under 100 line items.' }
  }
  if (items.length === 0) return { error: 'Add at least one line item.' }
  return items
}

function quoteTotals(items: QuotationItemInput[], taxes: Tax[]) {
  const lines = items.map((i) => ({ ...i, amount: round2(i.quantity * i.unit_rate) }))
  const subtotal = round2(lines.reduce((sum, i) => sum + i.amount, 0))
  const taxAmount = taxTotal(subtotal, taxes)
  return { lines, subtotal, taxAmount, total: round2(subtotal + taxAmount) }
}

async function nextQuotationNumber(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { count } = await supabase
    .from('quotations')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  const base = (count ?? 0) + 1
  for (let attempt = 0; attempt < NUMBER_ATTEMPTS; attempt += 1) {
    const candidate = `QUO-${String(base + attempt).padStart(4, '0')}`
    const { data } = await supabase
      .from('quotations')
      .select('id')
      .eq('user_id', userId)
      .eq('number', candidate)
      .maybeSingle()
    if (!data) return candidate
  }
  return `QUO-${Date.now()}`
}

export async function createQuotation(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const gateError = featureError(await resolvePlan(supabase, userId), 'quotations')
  if (gateError) return { error: gateError }

  const clientId = text(formData, 'client_id')
  const projectId = optionalText(formData, 'project_id')
  const issueDate = text(formData, 'issue_date')
  const validUntil = optionalText(formData, 'valid_until')
  const currencyRaw = optionalText(formData, 'currency')
  const notes = optionalText(formData, 'notes')
  const terms = optionalText(formData, 'terms')
  const itemsRaw = text(formData, 'items')
  const taxesRaw = text(formData, 'taxes')

  if (!isUuid(clientId)) return { error: 'Pick a client for this quotation.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!DATE_RE.test(issueDate)) return { error: 'Pick a valid issue date.' }
  if (validUntil && !DATE_RE.test(validUntil)) return { error: 'Pick a valid expiry date.' }
  if (validUntil && validUntil < issueDate) return { error: 'The expiry date must be after the issue date.' }
  if (notes && notes.length > 4000) return { error: 'Keep the notes under 4,000 characters.' }
  if (terms && terms.length > 4000) return { error: 'Keep the terms under 4,000 characters.' }

  const items = parseItems(itemsRaw)
  if ('error' in items) return { error: items.error }

  let taxes: Tax[] = []
  try {
    taxes = coerceTaxes(JSON.parse(taxesRaw || '[]'))
  } catch {
    return { error: 'The tax settings could not be read.' }
  }

  // Resolve currency: explicit pick wins, else the client's, else PHP.
  let currency = currencyRaw && isCurrency(currencyRaw) ? normalizeCurrency(currencyRaw) : null
  if (!currency) {
    const { data: client } = await supabase.from('clients').select('currency').eq('id', clientId).is('deleted_at', null).maybeSingle()
    currency = normalizeCurrency(client?.currency)
  }

  const { lines, subtotal, taxAmount, total } = quoteTotals(items, taxes)
  const number = await nextQuotationNumber(supabase, userId)

  const { data: quote, error } = await supabase
    .from('quotations')
    .insert({
      user_id: userId,
      client_id: clientId,
      project_id: projectId || null,
      number,
      issue_date: issueDate,
      valid_until: validUntil || null,
      currency,
      items: lines,
      taxes,
      subtotal,
      tax_amount: taxAmount,
      total,
      notes: notes || null,
      terms: terms || null,
    })
    .select('id')
    .single()

  if (error) {
    logError('create quotation failed', { error })
    return { error: 'Could not save the quotation — please try again.' }
  }

  redirect(`/quotations/${quote.id}`)
}

export async function updateQuotation(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }

  const supabase = await createClient()
  const clientId = text(formData, 'client_id')
  const projectId = optionalText(formData, 'project_id')
  const issueDate = text(formData, 'issue_date')
  const validUntil = optionalText(formData, 'valid_until')
  const currencyRaw = optionalText(formData, 'currency')
  const notes = optionalText(formData, 'notes')
  const terms = optionalText(formData, 'terms')
  const itemsRaw = text(formData, 'items')
  const taxesRaw = text(formData, 'taxes')

  if (!isUuid(clientId)) return { error: 'Pick a client for this quotation.' }
  if (projectId && !isUuid(projectId)) return { error: 'That project could not be found.' }
  if (!DATE_RE.test(issueDate)) return { error: 'Pick a valid issue date.' }
  if (validUntil && !DATE_RE.test(validUntil)) return { error: 'Pick a valid expiry date.' }
  if (validUntil && validUntil < issueDate) return { error: 'The expiry date must be after the issue date.' }

  const items = parseItems(itemsRaw)
  if ('error' in items) return { error: items.error }

  let taxes: Tax[] = []
  try {
    taxes = coerceTaxes(JSON.parse(taxesRaw || '[]'))
  } catch {
    return { error: 'The tax settings could not be read.' }
  }

  let currency = currencyRaw && isCurrency(currencyRaw) ? normalizeCurrency(currencyRaw) : null
  if (!currency) {
    const { data: client } = await supabase.from('clients').select('currency').eq('id', clientId).is('deleted_at', null).maybeSingle()
    currency = normalizeCurrency(client?.currency)
  }

  const { data: existing } = await supabase
    .from('quotations')
    .select('status')
    .eq('id', id)
    .maybeSingle()
  if (!existing) return { error: 'That quotation could not be found.' }
  // Accepted/declined/converted quotes are records — editing them would
  // rewrite what the client already answered.
  if (existing.status !== 'draft' && existing.status !== 'sent') {
    return { error: 'Only draft or sent quotations can be edited.' }
  }

  const { lines, subtotal, taxAmount, total } = quoteTotals(items, taxes)
  const { error } = await supabase
    .from('quotations')
    .update({
      client_id: clientId,
      project_id: projectId || null,
      issue_date: issueDate,
      valid_until: validUntil || null,
      currency,
      items: lines,
      taxes,
      subtotal,
      tax_amount: taxAmount,
      total,
      notes: notes || null,
      terms: terms || null,
    })
    .eq('id', id)

  if (error) {
    logError('update quotation failed', { error })
    return { error: 'Could not save the quotation — please try again.' }
  }

  revalidatePath('/quotations')
  revalidatePath(`/quotations/${id}`)
  return { ok: 'Quotation saved.' }
}

export async function deleteQuotation(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('quotations').delete().eq('id', id)
  if (error) {
    logError('delete quotation failed', { error })
    return { error: 'Could not delete the quotation — please try again.' }
  }

  revalidatePath('/quotations')
  redirect('/quotations')
}

// Owner-tracked lifecycle: draft → sent → accepted/declined. Converting to an
// invoice is a separate action once the quote is accepted.
export async function setQuotationStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const status = text(formData, 'status')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }
  if (!['sent', 'accepted', 'declined'].includes(status)) return { error: 'Unknown status.' }

  const supabase = await createClient()
  const patch: Record<string, unknown> = { status }
  if (status === 'sent') patch.sent_at = new Date().toISOString()
  if (status === 'accepted' || status === 'declined') patch.responded_at = new Date().toISOString()

  // Only forward moves are allowed — a declined quote can't jump back to sent,
  // and answered quotes can't be re-answered.
  const { data, error } = await supabase
    .from('quotations')
    .update(patch)
    .eq('id', id)
    .in('status', status === 'sent' ? ['draft'] : ['sent'])
    .select('id')
    .maybeSingle()

  if (error) {
    logError('set quotation status failed', { error })
    return { error: 'Could not update the quotation — please try again.' }
  }
  if (!data) {
    return {
      error:
        status === 'sent'
          ? 'Only draft quotations can be marked as sent.'
          : 'Only sent quotations can be marked as accepted or declined.',
    }
  }

  // An accepted quote with no project gets one automatically (pref-gated) —
  // the work needs a home before phases, time and invoices attach to it.
  if (status === 'accepted') {
    const { data: claimsData } = await supabase.auth.getClaims()
    const userId = claimsData?.claims?.sub
    if (userId) await createProjectForAcceptedQuote(supabase, userId, id)
  }

  revalidatePath('/quotations')
  revalidatePath(`/quotations/${id}`)
  return { ok: `Quotation marked as ${status}.` }
}

// Best-effort: a failure here never fails the status change — the quote is
// already accepted, and the project can be created by hand.
async function createProjectForAcceptedQuote(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  quoteId: string,
): Promise<void> {
  try {
    const prefs = await loadAutomationPrefs(supabase, [userId])
    if (prefs.get(userId)?.quoteAutoProject === false) return

    const { data: quote } = await supabase
      .from('quotations')
      .select('client_id, project_id, number, notes')
      .eq('id', quoteId)
      .maybeSingle()
    if (!quote || quote.project_id) return

    const { data: client } = await supabase
      .from('clients')
      .select('name')
      .eq('id', quote.client_id as string)
      .maybeSingle()

    const { data: project, error } = await supabase
      .from('projects')
      .insert({
        user_id: userId,
        client_id: quote.client_id,
        name: `${(client?.name as string | undefined) ?? 'Client'} — ${quote.number as string}`,
        description: (quote.notes as string | null) ?? null,
        status: 'active',
      })
      .select('id')
      .single()
    if (error || !project) {
      logError('create project from quotation failed', { error })
      return
    }

    const { error: linkError } = await supabase
      .from('quotations')
      .update({ project_id: project.id })
      .eq('id', quoteId)
    if (linkError) logError('link quotation to new project failed', { error: linkError })
  } catch (error) {
    logError('create project from quotation failed', { error })
  }
}

// Email the quotation to the client — PDF attached, portal hub button when the
// client has a portal. Drafts flip to 'sent' on success; already-sent quotes
// can be re-sent (the email just goes out again, status untouched).
export async function sendQuotation(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  if (!emailConfigured()) {
    return { error: 'Email is not set up yet — add RESEND_API_KEY and EMAIL_FROM to enable sending.' }
  }

  const quote = await fetchQuotationSnapshot(supabase, id, userId)
  if (!quote) return { error: 'That quotation could not be found.' }
  if (quote.status === 'converted' || quote.status === 'declined') {
    return { error: 'Only draft or sent quotations can be emailed.' }
  }

  const to = quote.client?.email?.trim()
  if (!to || !isEmail(to)) {
    return { error: 'Add a valid email address to this client before sending.' }
  }

  const base = await siteUrl()
  let portalLink: string | null = null
  if (base && quote.clientId) {
    const { data: portalClient } = await supabase
      .from('clients')
      .select('portal_code, portal_enabled')
      .eq('id', quote.clientId)
      .maybeSingle()
    if (portalClient?.portal_enabled && portalClient.portal_code) {
      portalLink = `${base}/portal?code=${portalClient.portal_code}`
    }
  }

  let pdfBase64: string
  try {
    const bytes = await buildQuotationPdf(quote)
    pdfBase64 = Buffer.from(bytes).toString('base64')
  } catch (error) {
    logError('render quotation pdf failed', { error })
    return { error: 'Could not prepare the PDF — please try again.' }
  }

  const { subject, html, text: body } = renderQuotationEmail(quote, portalLink, true)
  const result = await sendEmail({
    to,
    subject,
    html,
    text: body,
    replyTo: quote.business.email ?? undefined,
    attachments: [{ filename: `${quote.number}.pdf`, content: pdfBase64 }],
  })
  if (!result.ok) return { error: result.error }

  // Only the draft→sent transition writes sent_at — a resend keeps the
  // original timestamp.
  if (quote.status === 'draft') {
    const { error: updateError } = await supabase
      .from('quotations')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'draft')
    if (updateError) logError('record quotation send failed', { error: updateError })
  }

  revalidatePath('/quotations')
  revalidatePath(`/quotations/${id}`)
  return { ok: `Quotation emailed to ${to}.` }
}

// Accepted quote → invoice draft. The invoice gets its own number and the
// quotation records which invoice it became, so the trail is one hop.
export async function convertQuotationToInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That quotation could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: quote } = await supabase
    .from('quotations')
    .select('client_id, project_id, issue_date, notes, terms, items, taxes, currency, status, invoice_id')
    .eq('id', id)
    .maybeSingle()
  if (!quote) return { error: 'That quotation could not be found.' }
  if (quote.status !== 'accepted') {
    return { error: 'Only accepted quotations can be converted to an invoice.' }
  }
  if (quote.invoice_id) return { error: 'This quotation already produced an invoice.' }

  const snapshot = await fetchQuotationSnapshot(supabase, id, userId)
  if (!snapshot) return { error: 'That quotation could not be found.' }

  const items = snapshot.items.map((i) => ({
    // Invoice lines have no inclusions field — fold them into the description
    // the same way rate-card inserts do.
    description: i.inclusions.length
      ? `${i.description} — includes: ${i.inclusions.join(', ')}`
      : i.description,
    quantity: i.quantity,
    unit_rate: i.unit_rate,
  }))
  const notes = [snapshot.notes, snapshot.terms ? `Terms: ${snapshot.terms}` : null]
    .filter(Boolean)
    .join('\n\n') || null

  const draft = await insertInvoiceDraft(supabase, {
    userId,
    clientId: quote.client_id,
    projectId: quote.project_id,
    issueDate: quote.issue_date,
    notes,
    taxes: snapshot.taxes,
    items,
    currency: quote.currency,
  })
  if (!draft.ok) return { error: draft.error }

  const { error: linkError } = await supabase
    .from('quotations')
    .update({ status: 'converted', invoice_id: draft.id })
    .eq('id', id)
  if (linkError) {
    logError('link quotation to invoice failed', { error: linkError })
    // The invoice exists — don't fail the whole action over the backlink.
  }

  revalidatePath('/quotations')
  revalidatePath(`/quotations/${id}`)
  revalidatePath('/invoices')
  redirect(`/invoices/${draft.id}`)
}

