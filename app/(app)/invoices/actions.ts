'use server'

import { logError } from '@/lib/log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { claimFormSubmission, releaseFormClaim, storeFormResponse } from '@/lib/form-idempotency'
import { attachmentPathsForParent, removeAttachmentObjects } from '@/lib/attachments-server'
import { decimalHours, formatDate, manilaToday, money as formatMoney } from '@/lib/format'
import { coerceTaxes, extractLateFee, round2, taxTotal } from '@/lib/tax'
import { emailConfigured, sendEmail } from '@/lib/email'
import { claimError } from '@/lib/payment-methods'
import { insertInvoiceDraft } from '@/lib/invoice-draft'
import { isCurrency, normalizeCurrency } from '@/lib/currency'
import { convertAmount, fxRate, homeCurrency } from '@/lib/fx'
import { isFixedRateProject } from '@/lib/fixed-rate'
import { fetchInvoiceSnapshot } from '@/lib/invoice'
import { planLimitError, resolvePlan } from '@/lib/plans'
import { renderInvoiceEmail } from '@/lib/invoice-email'
import { buildInvoicePdf } from '@/lib/invoice-pdf'
import { siteUrl } from '@/lib/site'
import { isEmail, isUuid, money, optionalText, text, type FormState } from '@/lib/validation'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

type TimeLine = { kind: 'time'; description?: string; entry_ids?: unknown }
type ManualLine = { kind: 'manual'; description?: string; quantity?: unknown; unit_rate?: unknown }
type Line = TimeLine | ManualLine

type EntryRateRow = {
  id: string
  duration_minutes: number | null
  billable: boolean
  invoice_id: string | null
  task:
    | {
        project: { id: string; name: string; hourly_rate: number | string | null; fixed_rate: number | string | null } | null
      }
    | null
}

export async function createInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const clientId = text(formData, 'client_id')
  const projectId = optionalText(formData, 'project_id')
  const issueDate = text(formData, 'issue_date')
  const dueDate = optionalText(formData, 'due_date')
  const notes = optionalText(formData, 'notes')
  const currency = optionalText(formData, 'currency')

  if (currency && !isCurrency(currency)) return { error: 'Choose a valid currency for this invoice.' }
  if (!isUuid(clientId)) return { error: 'Choose a client for this invoice.' }
  if (!DATE_RE.test(issueDate)) return { error: 'Enter a valid issue date.' }
  if (dueDate && !DATE_RE.test(dueDate)) return { error: 'Enter a valid due date, or leave it blank.' }

  let lines: Line[]
  try {
    const parsed = JSON.parse(String(formData.get('lines') ?? '[]'))
    if (!Array.isArray(parsed)) throw new Error('not an array')
    lines = parsed as Line[]
  } catch {
    return { error: 'Those invoice lines could not be read — please rebuild the invoice.' }
  }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const plan = await resolvePlan(supabase, userId)
  const { count: invoiceCount } = await supabase
    .from('invoices')
    .select('id', { count: 'exact', head: true })
  const invoiceLimitError = planLimitError(plan, 'invoices', invoiceCount ?? 0)
  if (invoiceLimitError) return { error: invoiceLimitError }

  const { data: client } = await supabase.from('clients').select('id, archived_at, currency, deleted_at').eq('id', clientId).is('deleted_at', null).maybeSingle()
  if (!client) return { error: 'That client could not be found.' }
  // The picker hides archived clients; this catches stale tabs and crafted
  // requests. Billing an archived client's existing draft is fine — that goes
  // through updateInvoice, which allows the client the invoice already has.
  if (client.archived_at) return { error: 'That client is archived — restore them first.' }

  // Project hourly rates are denominated in the client's currency. When the
  // invoice bills in a different currency, time lines convert through the FX
  // cache — the same conversion the form showed — so stored amounts agree.
  const clientCurrency = normalizeCurrency(client.currency)
  const invoiceCurrency = normalizeCurrency(currency ?? client.currency)

  const { data: profile } = await supabase.from('profiles').select('taxes').eq('id', userId).maybeSingle()
  const taxes = coerceTaxes(profile?.taxes)

  // --- Time lines: recompute from the real entries so amounts cannot be spoofed.
  const timeLines = lines.filter((l): l is TimeLine => l.kind === 'time')

  let timeFxRate: number | null = null
  if (clientCurrency !== invoiceCurrency && timeLines.length > 0) {
    timeFxRate = await fxRate(supabase, clientCurrency, invoiceCurrency)
    if (timeFxRate === null) {
      return {
        error: `No exchange rate is available for ${clientCurrency} → ${invoiceCurrency} — bill in ${clientCurrency} or try again later.`,
      }
    }
  }
  const allEntryIds = timeLines.flatMap((l) =>
    Array.isArray(l.entry_ids) ? l.entry_ids.filter((id): id is string => typeof id === 'string' && isUuid(id)) : []
  )

  const entriesById = new Map<string, EntryRateRow>()
  if (allEntryIds.length) {
    const { data: entries, error } = await supabase
      .from('time_entries')
      .select(
        'id, duration_minutes, billable, invoice_id, task:tasks(project:projects(id, name, hourly_rate, fixed_rate))',
      )
      .in('id', allEntryIds)
    if (error) {
      logError('load invoice time entries failed', { error })
      return { error: 'Could not read the tracked time — please try again.' }
    }
    for (const row of (entries ?? []) as unknown as EntryRateRow[]) {
      if (row.billable && row.invoice_id === null) entriesById.set(row.id, row)
    }
  }

  const items: { description: string; quantity: number; unit_rate: number }[] = []
  const linkedEntryIds: string[] = []

  // Only hourly time becomes a line. Fixed-price projects bill their flat fee
  // as a manual line; their tracked time is never billed.
  const hourlyLines: { description: string; minutes: number; rate: number; entryIds: string[] }[] = []

  for (const line of timeLines) {
    const ids = Array.isArray(line.entry_ids) ? line.entry_ids.filter((id): id is string => typeof id === 'string') : []
    const valid = ids.map((id) => entriesById.get(id)).filter((e): e is EntryRateRow => Boolean(e))
    if (valid.length === 0) continue

    // The database keeps these non-billable; this also covers rows written
    // before that rule and a stale form that still carries fixed project time.
    const hourly = valid.filter((e) => !isFixedRateProject(e.task?.project))
    const minutes = hourly.reduce((sum, e) => sum + (e.duration_minutes ?? 0), 0)
    if (minutes > 0) {
      hourlyLines.push({
        description: line.description?.trim() || 'Tracked time',
        minutes,
        rate: Number(hourly[0].task?.project?.hourly_rate ?? 0),
        entryIds: hourly.map((e) => e.id),
      })
    }
  }

  for (const line of hourlyLines) {
    const quantity = decimalHours(line.minutes)
    if (quantity <= 0) continue
    items.push({
      description: line.description,
      quantity,
      unit_rate: round2(line.rate * (timeFxRate ?? 1)),
    })
    linkedEntryIds.push(...line.entryIds)
  }

  // --- Manual lines: validate the numbers the user typed.
  for (const line of lines) {
    if (line.kind !== 'manual') continue
    const description = typeof line.description === 'string' ? line.description.trim() : ''
    const quantity = Number(line.quantity)
    const unitRate = Number(line.unit_rate)
    if (!description && !quantity) continue
    if (!Number.isFinite(quantity) || quantity < 0) return { error: 'A manual line has an invalid quantity.' }
    if (!Number.isFinite(unitRate) || unitRate < 0) return { error: 'A manual line has an invalid rate.' }
    if (quantity <= 0) continue
    items.push({ description: description || 'Item', quantity: round2(quantity), unit_rate: round2(unitRate) })
  }

  if (items.length === 0) return { error: 'Add at least one line with an amount before saving.' }

  const submissionKey = text(formData, 'submission_key')

  // Claimed only once every check has passed, so a validation error never
  // burns the key — the form stays usable for a corrected resubmit.
  //
  // Time lines were already self-protecting (an entry with an invoice_id is
  // skipped above), but manual lines were not: a resubmit used to mint a second
  // invoice containing them, or — with none — report the baffling "Add at
  // least one line" on a form the user clearly filled in.
  const claim = await claimFormSubmission(supabase, userId, submissionKey)
  if (claim.kind === 'in_progress') {
    return { error: 'That invoice is still being saved — give it a moment, then reload.' }
  }
  // A replay redirects to the invoice the first attempt created, so the person
  // lands where they expected instead of being told off for clicking twice.
  if (claim.kind === 'replay') {
    const replayed = claim.response as { invoiceId?: string }
    if (replayed?.invoiceId) {
      revalidatePath('/invoices')
      revalidatePath('/time')
      revalidatePath('/dashboard')
      redirect(`/invoices/${replayed.invoiceId}`)
    }
    return { error: 'That invoice was already created — reload the page to see it.' }
  }

  // Shared with the automation paths (weekly drafts, recurring invoices) so
  // numbering, tax math, and entry linking cannot drift between them.
  const draft = await insertInvoiceDraft(supabase, {
    userId,
    clientId,
    projectId: projectId && isUuid(projectId) ? projectId : null,
    issueDate,
    dueDate,
    notes,
    taxes,
    items,
    linkedEntryIds,
    currency,
  })

  if (!draft.ok) {
    await releaseFormClaim(supabase, userId, submissionKey)
    return { error: draft.error }
  }
  const invoiceId = draft.id

  await storeFormResponse(supabase, userId, submissionKey, { invoiceId })

  revalidatePath('/invoices')
  revalidatePath('/time')
  revalidatePath('/dashboard')
  redirect(`/invoices/${invoiceId}`)
}

type EditLine = { description?: unknown; quantity?: unknown; unit_rate?: unknown }

// Correcting a draft. Line items are replaced wholesale rather than diffed:
// nothing references invoice_items rows, so the identity of a line carries no
// meaning, and comparing old to new would add failure modes for no gain.
export async function updateInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const clientId = text(formData, 'client_id')
  const projectId = text(formData, 'project_id')
  const issueDate = text(formData, 'issue_date')
  const dueDate = text(formData, 'due_date')
  const notes = optionalText(formData, 'notes')
  const currency = optionalText(formData, 'currency')

  if (currency && !isCurrency(currency)) return { error: 'Choose a valid currency for this invoice.' }
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }
  if (!isUuid(clientId)) return { error: 'Choose a client.' }
  if (!DATE_RE.test(issueDate)) return { error: 'Enter a valid issue date.' }
  if (dueDate && !DATE_RE.test(dueDate)) return { error: 'Enter a valid due date, or leave it blank.' }

  let parsed: unknown
  try {
    parsed = JSON.parse(text(formData, 'lines'))
  } catch {
    return { error: 'The invoice lines could not be read — reload the page and try again.' }
  }
  if (!Array.isArray(parsed)) {
    return { error: 'The invoice lines could not be read — reload the page and try again.' }
  }

  // Same manual-line validation as createInvoice, so the two paths agree on
  // what counts as a usable line.
  const items: { description: string; quantity: number; unit_rate: number }[] = []
  for (const entry of parsed) {
    const line = entry as EditLine
    const description = typeof line.description === 'string' ? line.description.trim().slice(0, 200) : ''
    const quantity = Number(line.quantity)
    const unitRate = Number(line.unit_rate)
    if (!description && !quantity) continue
    if (!Number.isFinite(quantity) || quantity < 0) return { error: 'A line has an invalid quantity.' }
    if (!Number.isFinite(unitRate) || unitRate < 0) return { error: 'A line has an invalid rate.' }
    if (quantity <= 0) continue
    items.push({ description: description || 'Item', quantity: round2(quantity), unit_rate: round2(unitRate) })
  }
  if (items.length === 0) return { error: 'Add at least one line with an amount before saving.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // Draft-only: once sent, the client holds a copy and a public link, so
  // editing would silently rewrite what they were given. Void and reissue.
  const { data: current } = await supabase
    .from('invoices')
    .select('status, client_id, project_id, issue_date, due_date, notes, subtotal, tax_amount, total, taxes, currency')
    .eq('id', id)
    .maybeSingle()
  if (!current) return { error: 'That invoice could not be found.' }
  if (current.status !== 'draft') {
    return { error: 'Only draft invoices can be edited. Void this one and raise a new invoice instead.' }
  }

  const { data: client } = await supabase.from('clients').select('id, archived_at').eq('id', clientId).is('deleted_at', null).maybeSingle()
  if (!client) return { error: 'That client could not be found.' }
  // Correcting a draft whose client has since been archived stays possible —
  // only *pointing* the draft at a different archived client is refused.
  if (client.archived_at && clientId !== current.client_id) {
    return { error: 'That client is archived — restore them first.' }
  }

  // The invoice's own tax snapshot is reused, so correcting an amount never
  // silently applies a tax change the user has since made on their profile.
  const taxes = coerceTaxes(current.taxes, { includeLateFee: true })
  const subtotal = round2(items.reduce((sum, i) => sum + round2(i.quantity * i.unit_rate), 0))
  const taxAmount = taxTotal(subtotal, taxes)
  const total = round2(subtotal + taxAmount)

  const { data: oldItemsData } = await supabase
    .from('invoice_items')
    .select('id, description, quantity, unit_rate')
    .eq('invoice_id', id)
  const oldItems = (oldItemsData ?? []) as {
    id: string
    description: string
    quantity: number | string
    unit_rate: number | string
  }[]

  // supabase-js has no transaction, so capture the old state and undo by hand.
  // Restoring the lines with fresh ids is equivalent — nothing references them.
  async function rollback(insertedIds: string[], reason: string) {
    if (insertedIds.length) await supabase.from('invoice_items').delete().in('id', insertedIds)
    await supabase
      .from('invoices')
      .update({
        client_id: current!.client_id,
        project_id: current!.project_id,
        issue_date: current!.issue_date,
        due_date: current!.due_date,
        notes: current!.notes,
        subtotal: current!.subtotal,
        tax_amount: current!.tax_amount,
        total: current!.total,
        currency: current!.currency,
      })
      .eq('id', id)
    if (oldItems.length) {
      await supabase.from('invoice_items').insert(
        oldItems.map((item) => ({
          invoice_id: id,
          description: item.description,
          quantity: Number(item.quantity),
          unit_rate: Number(item.unit_rate),
        })),
      )
    }
    logError('update invoice lines failed', { error: reason })
  }

  const { error: headerError } = await supabase
    .from('invoices')
    .update({
      client_id: clientId,
      project_id: projectId && isUuid(projectId) ? projectId : null,
      issue_date: issueDate,
      due_date: dueDate || null,
      notes,
      subtotal,
      tax_amount: taxAmount,
      total,
      currency: currency ? currency.toUpperCase() : current.currency,
    })
    .eq('id', id)

  if (headerError) {
    logError('update invoice failed', { error: headerError })
    return { error: 'Could not save the invoice — please try again.' }
  }

  // Insert then delete, so a failure never leaves the invoice with no lines.
  const { data: inserted, error: insertError } = await supabase
    .from('invoice_items')
    .insert(items.map((item) => ({ ...item, invoice_id: id })))
    .select('id')

  // The insert's generated types narrow to `never` when an error is present, so
  // read the ids through one explicit helper rather than inline in each branch.
  const insertedIds = ((inserted ?? []) as { id: string }[]).map((row) => row.id)

  if (insertError) {
    await rollback(insertedIds, insertError.message)
    return { error: 'Could not save the invoice lines — please try again.' }
  }

  if (oldItems.length) {
    const { error: deleteError } = await supabase
      .from('invoice_items')
      .delete()
      .in('id', oldItems.map((item) => item.id))
    if (deleteError) {
      await rollback(insertedIds, deleteError.message)
      return { error: 'Could not save the invoice lines — please try again.' }
    }
  }

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  redirect(`/invoices/${id}`)
}

// Posting to the client's portal announcement feed is what "the client sees a
// new invoice" means — the portal already lists invoices, but an announcement
// is the noticeable signal. Only fires on the draft→sent transition, so
// re-sending an already-sent invoice never duplicates it.
async function announceInvoiceSent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  snapshot: Awaited<ReturnType<typeof fetchInvoiceSnapshot>>,
  link: string | null,
): Promise<void> {
  if (!snapshot?.clientId) return
  const { error } = await supabase.from('announcements').insert({
    user_id: userId,
    title: `Invoice ${snapshot.number} — ${formatMoney(snapshot.total, snapshot.currency)}`,
    body:
      `Invoice ${snapshot.number}${snapshot.projectName ? ` for ${snapshot.projectName}` : ''} is ready for payment.` +
      (snapshot.dueDate ? ` Please pay by ${formatDate(snapshot.dueDate)}.` : '') +
      (link ? `\n\nPay online: ${link}` : ''),
    client_ids: [snapshot.clientId],
  })
  if (error) logError('invoice announcement failed', { error })
}

export async function sendInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  if (!emailConfigured()) {
    return { error: 'Email is not set up yet — add RESEND_API_KEY and EMAIL_FROM to enable sending.' }
  }

  const { data: row } = await supabase
    .from('invoices')
    .select('public_token, status')
    .eq('id', id)
    .maybeSingle()
  if (!row) return { error: 'That invoice could not be found.' }
  if (row.status === 'void') return { error: 'Voided invoices cannot be sent.' }

  const snapshot = await fetchInvoiceSnapshot(supabase, id, userId)
  if (!snapshot) return { error: 'That invoice could not be found.' }

  const to = snapshot.client?.email?.trim()
  if (!to || !isEmail(to)) {
    return { error: 'Add a valid email address to this client before sending.' }
  }

  const base = await siteUrl()
  const link = base ? `${base}/i/${row.public_token}` : null

  // The client hub deep-links into the portal when the client has one enabled
  // — the ?code= param runs the same lookup as typing the code by hand.
  let portalLink: string | null = null
  if (base && snapshot.clientId) {
    const { data: portalClient } = await supabase
      .from('clients')
      .select('portal_code, portal_enabled')
      .eq('id', snapshot.clientId)
      .maybeSingle()
    if (portalClient?.portal_enabled && portalClient.portal_code) {
      portalLink = `${base}/portal?code=${portalClient.portal_code}`
    }
  }

  let pdfBase64: string
  try {
    const bytes = await buildInvoicePdf(snapshot)
    pdfBase64 = Buffer.from(bytes).toString('base64')
  } catch (error) {
    logError('render invoice pdf failed', { error })
    return { error: 'Could not prepare the PDF — please try again.' }
  }

  const { subject, html, text: body } = renderInvoiceEmail(snapshot, link, true, portalLink)
  const result = await sendEmail({
    to,
    subject,
    html,
    text: body,
    replyTo: snapshot.business.email ?? undefined,
    attachments: [{ filename: `${snapshot.number}.pdf`, content: pdfBase64 }],
  })
  if (!result.ok) return { error: result.error }

  const { error: updateError } = await supabase
    .from('invoices')
    .update({
      sent_at: new Date().toISOString(),
      sent_to: to,
      ...(row.status === 'draft' ? { status: 'sent' as const } : {}),
    })
    .eq('id', id)
  if (updateError) logError('record invoice send failed', { error: updateError })
  else if (row.status === 'draft') await announceInvoiceSent(supabase, userId, snapshot, link)

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  return { ok: `Invoice emailed to ${to}.` }
}

export async function markInvoiceSent(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // .select() tells us whether this call actually flipped draft→sent — only
  // that transition posts the portal announcement.
  const { data: flipped, error } = await supabase
    .from('invoices')
    .update({ status: 'sent' })
    .eq('id', id)
    .eq('status', 'draft')
    .select('id, public_token')
  if (error) {
    logError('mark invoice sent failed', { error })
    return { error: 'Could not update the invoice — please try again.' }
  }
  if (flipped?.length) {
    const snapshot = await fetchInvoiceSnapshot(supabase, id, userId)
    const base = await siteUrl()
    const token = (flipped[0] as { public_token?: string }).public_token
    await announceInvoiceSent(supabase, userId, snapshot, base && token ? `${base}/i/${token}` : null)
  }

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  return { ok: 'Invoice marked as sent.' }
}

export async function voidInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('invoices').update({ status: 'void' }).eq('id', id)
  if (error) {
    logError('void invoice failed', { error })
    return { error: 'Could not void the invoice — please try again.' }
  }

  // Return the tracked time to the unbilled pool.
  await supabase.from('time_entries').update({ invoice_id: null }).eq('invoice_id', id)

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  revalidatePath('/time')
  return { ok: 'Invoice voided. Its time is available to bill again.' }
}

export async function deleteInvoice(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: invoice } = await supabase.from('invoices').select('status').eq('id', id).maybeSingle()
  if (!invoice) return { error: 'That invoice could not be found.' }
  if (invoice.status !== 'draft') {
    return { error: 'Only draft invoices can be deleted. Void a sent invoice instead.' }
  }

  // Remove Storage objects before the cascading delete drops their metadata rows.
  await removeAttachmentObjects(supabase, await attachmentPathsForParent(supabase, { invoice_id: id }))

  const { error } = await supabase.from('invoices').delete().eq('id', id).eq('status', 'draft')
  if (error) {
    logError('delete invoice failed', { error })
    return { error: 'Could not delete the invoice — please try again.' }
  }

  revalidatePath('/invoices')
  revalidatePath('/time')
  redirect('/invoices')
}

export async function applyInvoiceLateFee(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const [{ data: invoice }, { data: profile }] = await Promise.all([
    supabase
      .from('invoice_balances')
      .select('id, status, base_status, due_date, subtotal, taxes, balance')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle(),
    supabase.from('profiles').select('taxes').eq('id', userId).maybeSingle(),
  ])

  if (!invoice) return { error: 'That invoice could not be found.' }
  if (invoice.base_status !== 'sent' || invoice.status === 'paid' || Number(invoice.balance) <= 0) {
    return { error: 'Late fees can only be applied to unpaid sent invoices.' }
  }
  const today = manilaToday()
  if (!invoice.due_date || invoice.due_date >= today) {
    return { error: 'This invoice is not past its due date yet.' }
  }

  const lateFee = extractLateFee(profile?.taxes)
  if (!lateFee) {
    return { error: 'Enable an optional late fee in Settings → Business first.' }
  }
  if (extractLateFee(invoice.taxes)) {
    return { error: 'A late fee has already been applied to this invoice.' }
  }

  const subtotal = round2(Number(invoice.subtotal))
  const nextTaxes = [...coerceTaxes(invoice.taxes), lateFee]
  const nextTaxAmount = taxTotal(subtotal, nextTaxes)
  const nextTotal = round2(subtotal + nextTaxAmount)

  const { error } = await supabase
    .from('invoices')
    .update({ taxes: nextTaxes, tax_amount: nextTaxAmount, total: nextTotal })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    logError('apply invoice late fee failed', { error })
    return { error: 'Could not apply the late fee — please try again.' }
  }

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  revalidatePath('/reports')
  revalidatePath('/dashboard')
  return { ok: 'Late fee applied.' }
}

export async function removeInvoiceLateFee(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { data: invoice } = await supabase
    .from('invoice_balances')
    .select('id, status, base_status, subtotal, taxes')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()

  if (!invoice) return { error: 'That invoice could not be found.' }
  if (invoice.base_status === 'void' || invoice.status === 'paid') {
    return { error: 'You cannot change charges on a paid or void invoice.' }
  }
  if (!extractLateFee(invoice.taxes)) {
    return { error: 'This invoice does not have a late fee applied.' }
  }

  const subtotal = round2(Number(invoice.subtotal))
  const nextTaxes = coerceTaxes(invoice.taxes)
  const nextTaxAmount = taxTotal(subtotal, nextTaxes)
  const nextTotal = round2(subtotal + nextTaxAmount)

  const { error } = await supabase
    .from('invoices')
    .update({ taxes: nextTaxes, tax_amount: nextTaxAmount, total: nextTotal })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    logError('remove invoice late fee failed', { error })
    return { error: 'Could not remove the late fee — please try again.' }
  }

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  revalidatePath('/reports')
  revalidatePath('/dashboard')
  return { ok: 'Late fee removed.' }
}

export async function addPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const invoiceId = text(formData, 'invoice_id')
  const paidAt = text(formData, 'paid_at')
  const method = optionalText(formData, 'method')
  const note = optionalText(formData, 'note')
  const submissionKey = text(formData, 'submission_key')
  const paidCurrencyInput = optionalText(formData, 'currency')

  if (!isUuid(invoiceId)) return { error: 'That invoice could not be found.' }
  if (!DATE_RE.test(paidAt)) return { error: 'Enter a valid payment date.' }
  if (paidCurrencyInput && !isCurrency(paidCurrencyInput)) {
    return { error: 'Choose a valid payment currency.' }
  }

  const rawAmount = String(formData.get('amount') ?? '').replace(/[₱,\s]/g, '').replace(/^p/i, '')
  const amount = Number(rawAmount)
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Enter a payment amount greater than zero.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // A resubmit (double-click, back button, network retry) carries the same key
  // and must not write a second row — the money would double-count.
  const claim = await claimFormSubmission(supabase, userId, submissionKey)
  if (claim.kind === 'replay') return claim.response as FormState
  if (claim.kind === 'in_progress') {
    return { error: 'That payment is still being saved — give it a moment, then reload.' }
  }

  const { data: invoice } = await supabase
    .from('invoices')
    .select('status, currency')
    .eq('id', invoiceId)
    .maybeSingle()
  if (!invoice) {
    await releaseFormClaim(supabase, userId, submissionKey)
    return { error: 'That invoice could not be found.' }
  }
  if (invoice.status === 'void') {
    await releaseFormClaim(supabase, userId, submissionKey)
    return { error: 'You cannot record a payment against a void invoice.' }
  }

  // `amount` on the payment row always settles in the invoice's currency so
  // invoice_balances keeps working. When the client paid in another currency,
  // the paid side is stored alongside it: what arrived, the rate used, and the
  // home-currency equivalent frozen at record time.
  const invoiceCurrency = normalizeCurrency(invoice.currency)
  const paidCurrency = paidCurrencyInput ? normalizeCurrency(paidCurrencyInput) : invoiceCurrency

  let settled = round2(amount)
  let paidAmount: number | null = null
  let rateUsed: number | null = null
  if (paidCurrency !== invoiceCurrency) {
    const rate = await fxRate(supabase, paidCurrency, invoiceCurrency)
    if (rate === null) {
      await releaseFormClaim(supabase, userId, submissionKey)
      return {
        error: `No exchange rate is available for ${paidCurrency} → ${invoiceCurrency} right now — record the invoice-currency amount instead.`,
      }
    }
    settled = round2(amount * rate)
    paidAmount = round2(amount)
    rateUsed = rate
  }

  const home = await homeCurrency(supabase, userId)
  const amountHome = await convertAmount(supabase, settled, invoiceCurrency, home)

  const { error } = await supabase.from('payments').insert({
    user_id: userId,
    invoice_id: invoiceId,
    amount: settled,
    paid_at: paidAt,
    method,
    note,
    currency: paidCurrency === invoiceCurrency ? null : paidCurrency,
    paid_amount: paidAmount,
    fx_rate: rateUsed,
    amount_home: amountHome,
    home_currency: amountHome === null ? null : home,
  })

  if (error) {
    logError('add payment failed', { error })
    // Hand the key back so the form can be corrected and tried again.
    await releaseFormClaim(supabase, userId, submissionKey)
    return { error: 'Could not record the payment — please try again.' }
  }

  const result: FormState = { ok: 'Payment recorded.' }
  await storeFormResponse(supabase, userId, submissionKey, result)

  revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  return result
}

export async function updatePayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const invoiceId = text(formData, 'invoice_id')
  const paidAt = text(formData, 'paid_at')
  const method = optionalText(formData, 'method')
  const note = optionalText(formData, 'note')
  const amount = money(formData, 'amount')

  if (!isUuid(id)) return { error: 'That payment could not be found.' }
  if (!DATE_RE.test(paidAt)) return { error: 'Enter a valid payment date.' }
  if (amount === null || amount <= 0) return { error: 'Enter a payment amount greater than zero.' }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // Keep the paid-side fields consistent: `amount` is the invoice-currency
  // settlement, so a foreign-currency payment's original amount and the
  // home-currency equivalent are recomputed from it.
  const { data: existing } = await supabase
    .from('payments')
    .select('currency, fx_rate')
    .eq('id', id)
    .maybeSingle()

  const updates: Record<string, unknown> = { amount: round2(amount), paid_at: paidAt, method, note }
  if (existing?.currency && Number(existing.fx_rate) > 0) {
    updates.paid_amount = round2(amount / Number(existing.fx_rate))
  }

  if (isUuid(invoiceId)) {
    const { data: invoice } = await supabase
      .from('invoices')
      .select('status, currency')
      .eq('id', invoiceId)
      .maybeSingle()
    if (invoice?.status === 'void') return { error: 'You cannot change a payment on a void invoice.' }
    if (invoice) {
      const home = await homeCurrency(supabase, userId)
      const homeAmount = await convertAmount(supabase, round2(amount), normalizeCurrency(invoice.currency), home)
      updates.amount_home = homeAmount
      updates.home_currency = homeAmount === null ? null : home
    }
  }

  // `.select()` so a missing row reports an error rather than a false success.
  const { data: updated, error } = await supabase
    .from('payments')
    .update(updates)
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    logError('update payment failed', { error })
    return { error: 'Could not save the payment — please try again.' }
  }
  if (!updated) return { error: 'That payment could not be found.' }

  if (isUuid(invoiceId)) revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  return { ok: 'Payment updated.' }
}

export async function deletePayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  const invoiceId = text(formData, 'invoice_id')
  if (!isUuid(id)) return { error: 'That payment could not be found.' }

  const supabase = await createClient()
  const { error } = await supabase.from('payments').delete().eq('id', id)

  if (error) {
    logError('delete payment failed', { error })
    return { error: 'Could not delete the payment — please try again.' }
  }

  if (isUuid(invoiceId)) revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  return { ok: 'Payment removed.' }
}

// A client-submitted QR payment claim becomes a normal payments row once
// confirmed. The lock and the status check live in the database (see
// supabase/migrations/20261203120000_claim_review.sql): doing them here would
// leave a window between reading the claim and inserting the payment, which is
// exactly how the same claim got recorded twice.
export async function confirmPaymentClaim(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That payment could not be found.' }

  const supabase = await createClient()
  const { data: authData } = await supabase.auth.getClaims()
  const userId = authData?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  // The claim's amount is in whatever currency the client paid — settle it in
  // the invoice's currency here (Postgres can't reach the FX providers), and
  // pass the paid-side details plus the home equivalent to the RPC.
  const { data: claim } = await supabase
    .from('payment_claims')
    .select('amount, currency, invoice_id')
    .eq('id', id)
    .maybeSingle()

  let params: Record<string, unknown> = { p_claim_id: id }
  if (claim) {
    const { data: inv } = await supabase
      .from('invoices')
      .select('currency')
      .eq('id', claim.invoice_id)
      .maybeSingle()
    const invoiceCurrency = normalizeCurrency(inv?.currency)
    const claimAmount = Number(claim.amount)
    const claimCurrency =
      claim.currency && isCurrency(claim.currency) ? normalizeCurrency(claim.currency) : invoiceCurrency

    let settled = round2(claimAmount)
    let rateUsed: number | null = null
    if (claimCurrency !== invoiceCurrency) {
      const rate = await fxRate(supabase, claimCurrency, invoiceCurrency)
      if (rate === null) {
        return {
          error: `No exchange rate is available for ${claimCurrency} → ${invoiceCurrency} right now — the payment can't be confirmed yet.`,
        }
      }
      settled = round2(claimAmount * rate)
      rateUsed = rate
    }

    const home = await homeCurrency(supabase, userId)
    const homeAmount = await convertAmount(supabase, settled, invoiceCurrency, home)
    params = {
      p_claim_id: id,
      p_amount: settled,
      p_currency: claimCurrency,
      p_paid_amount: round2(claimAmount),
      p_fx_rate: rateUsed,
      p_amount_home: homeAmount,
      p_home_currency: homeAmount === null ? null : home,
    }
  }

  const { data, error } = await supabase.rpc('confirm_payment_claim', params)
  if (error) {
    logError('confirm payment claim failed', { error })
    return { error: claimError(error) }
  }

  const invoiceId = (data as { invoice_id?: string } | null)?.invoice_id
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  return { ok: 'Payment confirmed.' }
}

export async function rejectPaymentClaim(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That payment could not be found.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('reject_payment_claim', { p_claim_id: id })
  if (error) {
    logError('reject payment claim failed', { error })
    return { error: claimError(error) }
  }

  if (data) revalidatePath(`/invoices/${data as string}`)
  return { ok: 'Payment rejected.' }
}

// Rotating public_token kills every previously sent invoice link — use it when
// a link may have leaked. The client needs a fresh email for the new /i/ URL.
export async function rotateInvoiceLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, 'id')
  if (!isUuid(id)) return { error: 'That invoice could not be found.' }

  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (!userId) return { error: 'Your session expired — sign in again.' }

  const { error } = await supabase
    .from('invoices')
    .update({ public_token: crypto.randomUUID() })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) {
    logError('rotate invoice link failed', { error })
    return { error: 'Could not rotate the link — please try again.' }
  }

  revalidatePath(`/invoices/${id}`)
  revalidatePath('/invoices')
  return { ok: 'Link rotated — send the invoice again so the client gets the fresh URL.' }
}
