// Recurring invoices: active templates whose next_run_on has arrived become
// draft invoices through the shared insertInvoiceDraft path. Draft only —
// auto_send is stored for a future opt-in but the Phase 3 guardrail means
// nothing money-related ever leaves without a human.
//
// Idempotency is triple-layered: the run is claimed in automation_runs, the
// invoice carries automation_period = recurring:{id}:{next_run_on} (unique per
// user), and the template's next_run_on only advances after the draft lands.

import type { Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { insertInvoiceDraft, type DraftInvoiceLine } from '@/lib/invoice-draft'
import { manilaToday } from '@/lib/jobs/overdue-invoices'
import { advanceCadence, profileTaxes } from '@/lib/automations/shared'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { normalizeCurrency } from '@/lib/currency'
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

import { parseRecurringLines } from '@/lib/recurring-lines'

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
        payload: { templateId: row.id, dueDays: prefs.get(row.user_id)?.invoiceDueDays ?? DUE_DAYS },
      }))
  },

  async handle({ admin, item }) {
    const { templateId, dueDays } = item.payload as { templateId: string; dueDays?: number }
    // Loaded in the job, not at module scope: lib/fx is server-only, and the
    // pure line parser is unit-tested outside Next's server graph.
    const { convertAmount } = await import('@/lib/fx')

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

    // Resolve rate-card references against the *current* rate card — price,
    // description and inclusions are rebuilt fresh so rate edits propagate.
    // The stored unit_rate/rate_currency is the fallback if the rate was
    // deleted; FX failure falls back to the raw stored price (rare — the FX
    // cache is daily-refreshed).
    const rateIds = [...new Set(lines.filter((l) => l.rate_id).map((l) => l.rate_id as string))]
    const rateById = new Map<
      string,
      { name: string; unit: string; unit_rate: number | string; currency: string | null; inclusions: unknown }
    >()
    if (rateIds.length > 0) {
      const { data: rateRows, error: rateError } = await admin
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

    const { data: client } = await admin.from('clients').select('currency').eq('id', row.client_id).maybeSingle()
    const clientCurrency = normalizeCurrency(client?.currency)

    const items: DraftInvoiceLine[] = []
    for (const line of lines) {
      if (!line.rate_id) {
        items.push({ description: line.description, quantity: line.quantity, unit_rate: line.unit_rate })
        continue
      }
      const rate = rateById.get(line.rate_id)
      if (rate) {
        const converted = await convertAmount(admin, Number(rate.unit_rate), rate.currency, clientCurrency)
        items.push({
          description: describeRateLine(rate),
          quantity: line.quantity,
          unit_rate: round2(converted ?? Number(rate.unit_rate)),
        })
      } else {
        const converted = await convertAmount(admin, line.unit_rate, line.rate_currency, clientCurrency)
        items.push({
          description: `${line.description} (rate removed)`,
          quantity: line.quantity,
          unit_rate: round2(converted ?? line.unit_rate),
        })
      }
    }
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

    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'invoice.draft',
      title: `Recurring draft ${draft.number} ready — ${row.label}`,
      body: 'A recurring invoice was drafted for review. Sending stays manual.',
      href: `/invoices/${draft.id}`,
      dedupeKey: `invoice.draft:${draft.id}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
  },
}
