// Quotation follow-up: a sent quotation that sits unanswered gets one
// automatic nudge — a reminder email with the PDF attached, `days` after it
// was sent (the freelancer's `quoteFollowupDays` setting). Quotes that expired
// (valid_until passed) or were already answered are skipped.
//
// Fires once per quotation (`{id}:followup` period key). Exactly-once follows
// the runner contract: the freelancer notification is the dedupe marker,
// written before the email so a retry cannot double-send.

import type { DueItem, Job } from '@/lib/jobs/runner'
import { createNotification } from '@/lib/notifications'
import { fetchQuotationSnapshot } from '@/lib/quotation'
import { buildQuotationPdf } from '@/lib/quotation-pdf'
import { renderQuotationEmail } from '@/lib/quotation-email'
import { emailConfigured, sendEmail } from '@/lib/email'
import { isEmail } from '@/lib/validation'
import { manilaToday } from '@/lib/format'
import { siteUrl } from '@/lib/site'
import { loadAutomationPrefs } from '@/lib/automation-prefs'
import { logError } from '@/lib/log'

const DAY_MS = 24 * 60 * 60 * 1000

type QuoteRow = {
  id: string
  user_id: string
  client_id: string
  number: string
  sent_at: string | null
  valid_until: string | null
}

export const quotationFollowupJob: Job = {
  kind: 'quotation.followup',

  async findDue(admin) {
    const today = manilaToday()
    const now = Date.now()

    const { data, error } = await admin
      .from('quotations')
      .select('id, user_id, client_id, number, sent_at, valid_until')
      .eq('status', 'sent')

    if (error) throw new Error(`load follow-up candidates: ${error.message}`)

    const rows = ((data ?? []) as QuoteRow[]).filter(
      (row) => !row.valid_until || row.valid_until >= today,
    )
    if (rows.length === 0) return []

    const prefs = await loadAutomationPrefs(admin, [...new Set(rows.map((r) => r.user_id))])
    const enabled = rows.filter((row) => prefs.get(row.user_id)?.quoteFollowup === true)
    if (enabled.length === 0) return []

    const { data: clients } = await admin
      .from('clients')
      .select('id, email')
      .in('id', [...new Set(enabled.map((r) => r.client_id))])
    const emailByClient = new Map(
      ((clients ?? []) as { id: string; email: string | null }[])
        .filter((c) => c.email)
        .map((c) => [c.id, c.email as string]),
    )

    const items: DueItem[] = []
    for (const row of enabled) {
      const days = prefs.get(row.user_id)!.quoteFollowupDays
      const sentAt = row.sent_at ? Date.parse(row.sent_at) : NaN
      if (Number.isNaN(sentAt) || now < sentAt + days * DAY_MS) continue

      items.push({
        userId: row.user_id,
        periodKey: `${row.id}:followup`,
        payload: {
          quotationId: row.id,
          number: row.number,
          daysSinceSent: Math.floor((now - sentAt) / DAY_MS),
          clientEmail: emailByClient.get(row.client_id) ?? null,
        },
      })
    }
    return items
  },

  async handle({ admin, item }) {
    const p = item.payload as {
      quotationId: string
      number: string
      daysSinceSent: number
      clientEmail: string | null
    }

    // Notification first: it is the idempotency marker. `inserted: false`
    // means an earlier attempt already got this far — nothing is re-sent.
    const note = await createNotification(admin, {
      userId: item.userId,
      kind: 'quotation.followup',
      title: `Follow-up sent for ${p.number}`,
      body: `No answer ${p.daysSinceSent} day${p.daysSinceSent === 1 ? '' : 's'} after sending — we nudged the client automatically.`,
      href: `/quotations/${p.quotationId}`,
      dedupeKey: `quotation.followup:${p.quotationId}`,
    })
    if (!note.ok) throw new Error(`notification: ${note.error}`)
    if (!note.inserted) return

    const quote = await fetchQuotationSnapshot(admin, p.quotationId, item.userId)
    if (!quote) throw new Error('quotation snapshot not found')

    const to = (p.clientEmail ?? quote.client?.email ?? '').trim()
    const base = await siteUrl()

    let portalLink: string | null = null
    if (base && quote.clientId) {
      const { data: portalClient } = await admin
        .from('clients')
        .select('portal_code, portal_enabled')
        .eq('id', quote.clientId)
        .maybeSingle()
      if (portalClient?.portal_enabled && portalClient.portal_code) {
        portalLink = `${base}/portal?code=${portalClient.portal_code}`
      }
    }

    if (emailConfigured() && to && isEmail(to)) {
      let pdfBase64: string | null = null
      try {
        pdfBase64 = Buffer.from(await buildQuotationPdf(quote)).toString('base64')
      } catch (error) {
        logError('follow-up quotation pdf failed', { error })
      }

      const mail = renderQuotationEmail(quote, portalLink, pdfBase64 !== null, true)
      const result = await sendEmail({
        to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: quote.business.email ?? undefined,
        attachments: pdfBase64
          ? [{ filename: `${quote.number}.pdf`, content: pdfBase64 }]
          : undefined,
      })
      if (!result.ok) {
        // Hand the dedupe key back so the retried run sends for real.
        if (note.id) await admin.from('notifications').delete().eq('id', note.id)
        throw new Error(`email: ${result.error}`)
      }
    } else {
      logError('follow-up skipped: email not configured or no client address', {
        quotationId: p.quotationId,
      })
    }
  },
}
