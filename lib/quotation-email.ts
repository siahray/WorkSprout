// Branded transactional email for a quotation — same table-based, inline-styled
// approach as lib/invoice-email.ts. The PDF rides along as an attachment; the
// client hub button deep-links into the portal when the client has one.

import type { QuotationSnapshot } from '@/lib/quotation'
import { taxLines } from '@/lib/tax'
import { formatDate, formatPercent, money } from '@/lib/format'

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

// Title-case without mangling names that are already capitalized — only the
// first letter of each word is raised.
function titleCase(value: string): string {
  return value.replace(/(^|\s)(\S)/g, (_m, space: string, ch: string) => space + ch.toUpperCase())
}

export type QuotationEmail = { subject: string; html: string; text: string }

export function renderQuotationEmail(
  quote: QuotationSnapshot,
  portalLink: string | null,
  pdfAttached: boolean,
  followUp = false,
): QuotationEmail {
  const businessName = quote.business.name
  const firstName = (quote.client?.name ?? '').trim().split(/\s+/)[0] || 'there'
  const validLine = quote.validUntil ? `Valid until ${formatDate(quote.validUntil)}` : null
  const subject = followUp
    ? titleCase(`Following up on quotation ${quote.number} from ${businessName}`)
    : titleCase(`Quotation ${quote.number} from ${businessName}`)

  const rows = quote.items
    .map((item) => {
      const inclusions = item.inclusions.length
        ? `<div style="margin-top:3px;color:#5b6b66;font-size:12px;line-height:1.5;">${item.inclusions
            .map((inc) => `&bull; ${esc(inc)}`)
            .join('<br>')}</div>`
        : ''
      return `
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid rgba(14,47,39,0.08);color:${INK};font-size:14px;">${esc(item.description)}${inclusions}</td>
          <td style="padding:8px 0;border-bottom:1px solid rgba(14,47,39,0.08);color:${INK};font-size:14px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(money(item.amount, quote.currency))}</td>
        </tr>`
    })
    .join('')

  const taxRows = taxLines(quote.subtotal, quote.taxes)
    .map(
      (tax) => `
        <tr>
          <td style="padding:2px 0;color:#5b6b66;font-size:13px;">${esc(tax.label)} (${esc(formatPercent(tax.rate))})</td>
          <td style="padding:2px 0;color:#5b6b66;font-size:13px;text-align:right;font-variant-numeric:tabular-nums;">${esc(money(tax.amount, quote.currency))}</td>
        </tr>`,
    )
    .join('')

  const button = portalLink
    ? `
      <tr>
        <td style="padding:4px 32px 28px;">
          <a href="${esc(portalLink)}" style="display:inline-block;background:${SPROUT};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 26px;border-radius:10px;">Open Client Hub</a>
          ${pdfAttached ? `<p style="margin:14px 0 0;color:#5b6b66;font-size:13px;">A PDF copy is attached to this email.</p>` : ''}
        </td>
      </tr>`
    : pdfAttached
      ? `
      <tr>
        <td style="padding:4px 32px 28px;">
          <p style="margin:0;color:#5b6b66;font-size:13px;">A PDF copy is attached to this email.</p>
        </td>
      </tr>`
      : ''

  const termsBlock = quote.terms
    ? `
            <tr>
              <td style="padding:16px 32px 4px;">
                <p style="margin:0 0 4px;color:#5b6b66;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Terms</p>
                <p style="margin:0;color:#5b6b66;font-size:13px;line-height:1.6;white-space:pre-line;">${esc(quote.terms)}</p>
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
                <p style="margin:0;color:#5b6b66;font-size:14px;line-height:1.5;">${esc(businessName)} has sent you quotation <strong style="color:${INK};">${esc(quote.number)}</strong> for <strong style="color:${INK};">${esc(money(quote.total, quote.currency))}</strong>${validLine ? `, ${esc(validLine.toLowerCase())}` : ''}.${followUp ? ' Just bumping this in case it got buried — happy to answer questions or adjust the quote.' : ''}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 8px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding-bottom:10px;border-bottom:1px solid rgba(14,47,39,0.12);color:#5b6b66;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Description</td>
                    <td style="padding-bottom:10px;border-bottom:1px solid rgba(14,47,39,0.12);color:#5b6b66;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;text-align:right;">Amount</td>
                  </tr>
                  ${rows}
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 4px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding:2px 0;color:#5b6b66;font-size:13px;">Subtotal</td>
                    <td style="padding:2px 0;color:#5b6b66;font-size:13px;text-align:right;font-variant-numeric:tabular-nums;">${esc(money(quote.subtotal, quote.currency))}</td>
                  </tr>
                  ${taxRows}
                  <tr>
                    <td style="padding:10px 0 2px;border-top:1px solid rgba(14,47,39,0.12);color:${INK};font-size:15px;font-weight:700;">Total</td>
                    <td style="padding:10px 0 2px;border-top:1px solid rgba(14,47,39,0.12);color:${INK};font-size:15px;font-weight:700;text-align:right;font-variant-numeric:tabular-nums;">${esc(money(quote.total, quote.currency))}</td>
                  </tr>
                </table>
              </td>
            </tr>
            ${termsBlock}
            ${button}
            <tr>
              <td style="background:${SOFT};padding:20px 32px;border-top:1px solid rgba(14,47,39,0.08);">
                <p style="margin:0;color:#5b6b66;font-size:12px;line-height:1.6;">Sent by ${esc(businessName)}${quote.business.email ? ` &middot; ${esc(quote.business.email)}` : ''}.</p>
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
    `${businessName} has sent you quotation ${quote.number} for ${money(quote.total, quote.currency)}.${validLine ? ` ${validLine}.` : ''}${followUp ? ' Just bumping this in case it got buried — happy to answer questions or adjust the quote.' : ''}`,
    portalLink ? `Open your client hub: ${portalLink}` : '',
    pdfAttached ? 'A PDF copy is attached.' : '',
    quote.terms ? `Terms: ${quote.terms}` : '',
    '',
    `${businessName}${quote.business.email ? ` · ${quote.business.email}` : ''}`,
  ]
    .filter((line) => line !== '')
    .join('\n')

  return { subject, html, text }
}
