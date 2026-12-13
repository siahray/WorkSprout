// Client-facing overdue reminder. Same table-based, inline-styled approach as
// lib/invoice-email.ts so it survives mail clients; deliberately shorter —
// this is a nudge, not a second invoice.

import type { InvoiceSnapshot } from '@/lib/invoice'
import { formatDate, money } from '@/lib/format'

const INK = '#0E2F27'
const SPROUT = '#2E9E6B'
const SOFT = '#F4F8F5'

function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export type OverdueEmail = { subject: string; html: string; text: string }

export function renderOverdueEmail(input: {
  snapshot: InvoiceSnapshot
  daysOverdue: number
  link: string | null
}): OverdueEmail {
  const { snapshot: inv, daysOverdue, link } = input
  const businessName = inv.business.name
  const firstName = (inv.client?.name ?? '').trim().split(/\s+/)[0] || 'there'
  const amountDue = inv.balance > 0 ? inv.balance : inv.total
  const subject = `Reminder: invoice ${inv.number} is overdue`

  const button = link
    ? `
      <tr>
        <td style="padding:4px 32px 28px;">
          <a href="${esc(link)}" style="display:inline-block;background:${SPROUT};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 26px;border-radius:10px;">View &amp; pay invoice</a>
        </td>
      </tr>`
    : ''

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:${SOFT};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SOFT};">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid rgba(14,47,39,0.1);border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:${INK};padding:20px 32px;">
                <span style="color:#ffffff;font-size:16px;font-weight:700;letter-spacing:-0.01em;">${esc(businessName)}</span>
                <span style="color:rgba(255,255,255,0.6);font-size:12px;float:right;line-height:22px;">WorkSprout</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px 8px;">
                <p style="margin:0 0 6px;color:${INK};font-size:16px;">Hi ${esc(firstName)},</p>
                <p style="margin:0;color:#5b6b66;font-size:14px;line-height:1.5;">Just a friendly reminder that invoice <strong style="color:${INK};">${esc(inv.number)}</strong> for <strong style="color:${INK};">${esc(money(amountDue, inv.currency))}</strong> was due ${esc(formatDate(inv.dueDate))} and is now ${daysOverdue} day${daysOverdue === 1 ? '' : 's'} overdue.</p>
                <p style="margin:12px 0 0;color:#5b6b66;font-size:14px;line-height:1.5;">If you've already sent payment, please ignore this note — it may have crossed in the mail.</p>
              </td>
            </tr>
            ${button}
            <tr>
              <td style="background:${SOFT};padding:20px 32px;border-top:1px solid rgba(14,47,39,0.08);">
                <p style="margin:0;color:#5b6b66;font-size:12px;line-height:1.6;">Sent by ${esc(businessName)}${inv.business.email ? ` &middot; ${esc(inv.business.email)}` : ''}.</p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;color:#9aa8a3;font-size:11px;">Powered by WorkSprout</p>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const text = [
    `Hi ${firstName},`,
    '',
    `Just a reminder that invoice ${inv.number} for ${money(amountDue, inv.currency)} was due ${formatDate(inv.dueDate)} and is now ${daysOverdue} day${daysOverdue === 1 ? '' : 's'} overdue.`,
    'If you have already paid, please ignore this note.',
    link ? `View and pay it here: ${link}` : '',
    '',
    `${businessName}${inv.business.email ? ` · ${inv.business.email}` : ''}`,
  ]
    .filter((line) => line !== '')
    .join('\n')

  return { subject, html, text }
}

// Pre-due "payment bump": a gentle nudge sent a few days after the invoice
// goes out, while it is still unpaid but not yet late. Same shell as the
// overdue reminder so the client recognises the sender.
export function renderBumpEmail(input: {
  snapshot: InvoiceSnapshot
  daysSinceSent: number
  link: string | null
}): OverdueEmail {
  const { snapshot: inv, daysSinceSent, link } = input
  const businessName = inv.business.name
  const firstName = (inv.client?.name ?? '').trim().split(/\s+/)[0] || 'there'
  const amountDue = inv.balance > 0 ? inv.balance : inv.total
  const subject = `Invoice ${inv.number} is ready for payment`
  const duePart = inv.dueDate ? ` It is due ${formatDate(inv.dueDate)}.` : ''

  const button = link
    ? `
      <tr>
        <td style="padding:4px 32px 28px;">
          <a href="${esc(link)}" style="display:inline-block;background:${SPROUT};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 26px;border-radius:10px;">View &amp; pay invoice</a>
        </td>
      </tr>`
    : ''

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:${SOFT};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SOFT};">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid rgba(14,47,39,0.1);border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:${INK};padding:20px 32px;">
                <span style="color:#ffffff;font-size:16px;font-weight:700;letter-spacing:-0.01em;">${esc(businessName)}</span>
                <span style="color:rgba(255,255,255,0.6);font-size:12px;float:right;line-height:22px;">WorkSprout</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px 8px;">
                <p style="margin:0 0 6px;color:${INK};font-size:16px;">Hi ${esc(firstName)},</p>
                <p style="margin:0;color:#5b6b66;font-size:14px;line-height:1.5;">A quick nudge — invoice <strong style="color:${INK};">${esc(inv.number)}</strong> for <strong style="color:${INK};">${esc(money(amountDue, inv.currency))}</strong> was sent ${daysSinceSent} day${daysSinceSent === 1 ? '' : 's'} ago and is still unpaid.${esc(duePart)}</p>
                <p style="margin:12px 0 0;color:#5b6b66;font-size:14px;line-height:1.5;">If payment is already on its way, please ignore this note.</p>
              </td>
            </tr>
            ${button}
            <tr>
              <td style="background:${SOFT};padding:20px 32px;border-top:1px solid rgba(14,47,39,0.08);">
                <p style="margin:0;color:#5b6b66;font-size:12px;line-height:1.6;">Sent by ${esc(businessName)}${inv.business.email ? ` &middot; ${esc(inv.business.email)}` : ''}.</p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;color:#9aa8a3;font-size:11px;">Powered by WorkSprout</p>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const text = [
    `Hi ${firstName},`,
    '',
    `A quick nudge — invoice ${inv.number} for ${money(amountDue, inv.currency)} was sent ${daysSinceSent} day${daysSinceSent === 1 ? '' : 's'} ago and is still unpaid.${duePart}`,
    'If payment is already on its way, please ignore this note.',
    link ? `View and pay it here: ${link}` : '',
    '',
    `${businessName}${inv.business.email ? ` · ${inv.business.email}` : ''}`,
  ]
    .filter((line) => line !== '')
    .join('\n')

  return { subject, html, text }
}
