// Recurring invoices: active templates whose next_run_on has arrived become
// invoices through the shared insertInvoiceDraft path. Drafts wait for human
// review unless the template opts into auto_send *and* the user's
// autoSendRecurring pref is on — then the job emails it like sendInvoice does.
//
// Idempotency is triple-layered: the run is claimed in automation_runs, the
// invoice carries automation_period = recurring:{id}:{next_run_on} (unique per
// user), and the template's next_run_on only advances after the draft lands.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Job } from '@/lib/jobs/runner'
import { logError } from '@/lib/log'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft, type DraftInvoiceLine } from '@/lib/invoice-draft'
import { fetchInvoiceSnapshot } from '@/lib/invoice'
import { buildInvoicePdf } from '@/lib/invoice-pdf'
import { renderInvoiceEmail } from '@/lib/invoice-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { siteUrl } from '@/lib/site'
import { isEmail } from '@/lib/validation'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { advanceCadence, profileTaxes } from '@/lib/automations/shared'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { normalizeCurrency } from '@/lib/currency'
import { parseRecurringLines, type RecurringLine } from '@/lib/recurring-lines'
import { describeRateLine } from '@/lib/service-rates'
import { round2 } from '@/lib/tax'

type RecurringRow = {
  id: string
  user_id: string
  client_id: string
  project_id: string | null
  label: string
  cadence: 'weekly' | 'monthly'
  lines: unknown
  next_run_on: string
  auto_send: boolean
}

const DUE_DAYS = 14

export const recurringInvoiceJob: Job = {
  kind: 'invoice.recurring',

  async findDue(admin) {
    const today = manilaToday()
    const { data, error } = await admin
      .from('recurring_invoices')
      .select('id, user_id, client_id, project_id, label, cadence, lines, next_run_on, auto_send')
      .eq('status', 'active')
      .lte('next_run_on', today)

    if (error) throw new Error(`load recurring invoices: ${error.message}`)

    const rows = ((data ?? []) as RecurringRow[]).filter(
      (row) => parseRecurringLines(row.lines) !== null,
    )
    if (rows.length === 0) return []

    // Users who turned off recurring drafts keep their templates paused by
    // the job — templates themselves stay untouched.
    const prefs = await loadAutomationPrefs(admin, [...new Set(rows.map((r) => r.user_id))])

    return rows
      .filter((row) => prefs.get(row.user_id)?.recurringInvoices !== false)
      .map((row) => ({
        userId: row.user_id,
        periodKey: `recurring:${row.id}:${row.next_run_on}`,
        payload: {
          templateId: row.id,
          dueDays: prefs.get(row.user_id)?.invoiceDueDays ?? DUE_DAYS,
          autoSend: row.auto_send && prefs.get(row.user_id)?.autoSendRecurring !== false,
        },
      }))
  },

  async handle({ admin, item }) {
    const { templateId, dueDays, autoSend } = item.payload as {
      templateId: string
      dueDays?: number
      autoSend?: boolean
    }
    const { data: template, error } = await admin
      .from('recurring_invoices')
      .select('id, user_id, client_id, project_id, label, cadence, lines, next_run_on, auto_send')
      .eq('id', templateId)
      .eq('user_id', item.userId)
      .eq('status', 'active')
      .maybeSingle()
    if (error) throw new Error(`load template: ${error.message}`)
    if (!template) return // paused or deleted since findDue

    const row = template as RecurringRow
    const lines = parseRecurringLines(row.lines)
    if (!lines) throw new Error('template lines are invalid')

    const { data: client } = await admin.from('clients').select('currency').eq('id', row.client_id).maybeSingle()
    const clientCurrency = normalizeCurrency(client?.currency)

    const items = await recurringTemplateItems(admin, lines, clientCurrency)
    if (items.length === 0) throw new Error('template produced no invoice lines')

    const period = `recurring:${row.id}:${row.next_run_on}`
    const due = new Date(Date.parse(`${row.next_run_on}T00:00:00Z`) + (dueDays ?? DUE_DAYS) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)

    const draft = await insertInvoiceDraft(admin, {
      userId: item.userId,
      clientId: row.client_id,
      projectId: row.project_id,
      issueDate: row.next_run_on,
      dueDate: due,
      notes: `Recurring — ${row.label}. Review before sending.`,
      taxes: await profileTaxes(admin, item.userId),
      items,
      automationPeriod: period,
    })
    if (!draft.ok) throw new Error(`draft invoice: ${draft.error}`)

    // Advance the schedule whether the draft was fresh or a replay — either
    // way this period is done.
    const { error: advanceError } = await admin
      .from('recurring_invoices')
      .update({
        next_run_on: advanceCadence(row.next_run_on, row.cadence),
        last_run_on: row.next_run_on,
      })
      .eq('id', row.id)
      .eq('user_id', item.userId)
    if (advanceError) throw new Error(`advance schedule: ${advanceError.message}`)

    if (draft.duplicate) return

    // Auto-send is strictly opt-in per template and per user pref. Any failure
    // (no email configured, missing client email, send error) degrades to the
    // normal "draft ready" notification — the invoice itself is never lost.
    let sentTo: string | null = null
    if (autoSend) {
      sentTo = await sendDraftInvoice(admin, item.userId, draft.id)
    }

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: sentTo
        ? `Recurring invoice ${draft.number} sent — ${row.label}`
        : `Recurring draft ${draft.number} ready — ${row.label}`,
      body: sentTo
        ? `Auto-sent to ${sentTo}.`
        : 'A recurring invoice was drafted for review. Sending stays manual.',
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}

// Resolve template lines into invoice lines against the *current* rate card —
// price, description and inclusions are rebuilt fresh so rate edits propagate.
// The stored unit_rate/rate_currency is the fallback if the rate was deleted;
// FX failure falls back to the raw stored price (rare — the FX cache is
// daily-refreshed). Shared by the cron job and the manual "run now" action.
export async function recurringTemplateItems(
  db: SupabaseClient,
  lines: RecurringLine[],
  clientCurrency: string,
): Promise<DraftInvoiceLine[]> {
  const { convertAmount } = await import('@/lib/fx')

  const rateIds = [...new Set(lines.filter((l) => l.rate_id).map((l) => l.rate_id as string))]
  const rateById = new Map<
    string,
    { name: string; unit: string; unit_rate: number | string; currency: string | null; inclusions: unknown }
  >()
  if (rateIds.length > 0) {
    const { data: rateRows, error: rateError } = await db
      .from('service_rates')
      .select('id, name, unit, unit_rate, currency, inclusions')
      .in('id', rateIds)
    if (rateError) throw new Error(`load rate card: ${rateError.message}`)
    for (const rate of (rateRows ?? []) as {
      id: string
      name: string
      unit: string
      unit_rate: number | string
      currency: string | null
      inclusions: unknown
    }[]) {
      rateById.set(rate.id, rate)
    }
  }

  const items: DraftInvoiceLine[] = []
  for (const line of lines) {
    if (!line.rate_id) {
      items.push({ description: line.description, quantity: line.quantity, unit_rate: line.unit_rate })
      continue
    }
    const rate = rateById.get(line.rate_id)
    if (rate) {
      const converted = await convertAmount(db, Number(rate.unit_rate), rate.currency, clientCurrency)
      items.push({
        description: describeRateLine(rate),
        quantity: line.quantity,
        unit_rate: round2(converted ?? Number(rate.unit_rate)),
      })
    } else {
      const converted = await convertAmount(db, line.unit_rate, line.rate_currency, clientCurrency)
      items.push({
        description: `${line.description} (rate removed)`,
        quantity: line.quantity,
        unit_rate: round2(converted ?? line.unit_rate),
      })
    }
  }
  return items
}

// The automation equivalent of the sendInvoice action: same PDF + email +
// draft→sent transition, driven by the service-role client. Returns the
// recipient on success; any failure (email not configured, no client address,
// send error) returns null so the caller falls back to the draft-ready note.
async function sendDraftInvoice(
  admin: SupabaseClient,
  userId: string,
  invoiceId: string,
): Promise<string | null> {
  try {
    if (!emailConfigured()) return null

    const [{ data: row }, snapshot] = await Promise.all([
      admin.from('invoices').select('public_token, status').eq('id', invoiceId).maybeSingle(),
      fetchInvoiceSnapshot(admin, invoiceId, userId),
    ])
    if (!row || !snapshot || row.status === 'void') return null

    const to = snapshot.client?.email?.trim()
    if (!to || !isEmail(to)) return null

    const base = await siteUrl()
    const link = base ? `${base}/i/${row.public_token}` : null

    let portalLink: string | null = null
    if (base && snapshot.clientId) {
      const { data: portalClient } = await admin
        .from('clients')
        .select('portal_code, portal_enabled')
        .eq('id', snapshot.clientId)
        .maybeSingle()
      if (portalClient?.portal_enabled && portalClient.portal_code) {
        portalLink = `${base}/portal?code=${portalClient.portal_code}`
      }
    }

    const bytes = await buildInvoicePdf(snapshot)
    const { subject, html, text: body } = renderInvoiceEmail(
      snapshot,
      link,
      true,
      portalLink,
    )
    const result = await sendEmail({
      to,
      subject,
      html,
      text: body,
      replyTo: snapshot.business.email ?? undefined,
      attachments: [{ filename: `${snapshot.number}.pdf`, content: Buffer.from(bytes).toString('base64') }],
    })
    if (!result.ok) {
      logError('auto-send recurring invoice failed', { error: result.error })
      return null
    }

    const { error: updateError } = await admin
      .from('invoices')
      .update({
        sent_at: new Date().toISOString(),
        sent_to: to,
        ...(row.status === 'draft' ? { status: 'sent' as const } : {}),
      })
      .eq('id', invoiceId)
    if (updateError) logError('record auto-sent invoice failed', { error: updateError })

    return to
  } catch (error) {
    logError('auto-send recurring invoice failed', { error })
    return null
  }
}
