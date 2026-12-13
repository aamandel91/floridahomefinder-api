/**
 * Home-value valuation email (initial + biweekly updates) with sold comps.
 * Dollar estimate is omitted from the body — CTA links to the full report.
 */

import { tenant as backendTenant } from '../config/tenant.config.js'
import type { CmaComparable } from './cma.js'
import { sendgridService } from './instances.js'
import { openPixelTag } from './emailEngagement.js'
import { logEmailSend, sendCampaign } from './emailSendLog.js'

const GOLD = '#7d6824'
const NAVY = '#0F1621'
const MUTED = '#6b7280'
const BODY_BG = '#f5f7f9'
const CARD_BORDER = '#e8ecf0'
const CTA_BG = '#2c5e86'

export interface HomeValueEmailComp {
  address: string
  soldPrice: number
  beds?: number
  baths?: number
  sqft?: number
  soldDate?: string
  distanceMi?: number
  photoUrl?: string
}

export interface HomeValueEmailPayload {
  toEmail: string
  toName?: string
  propertyAddress: string
  value: number
  low: number
  high: number
  previousValue?: number | null
  comparables: HomeValueEmailComp[]
  unsubscribeUrl: string
  /** Link behind the primary CTA (CMA / market report). Falls back to /home-value. */
  viewUrl?: string
  /** When true, subject is prefixed with [TEST] and no subscription is implied. */
  isTest?: boolean
  isUpdate?: boolean
  /** Subscription id: logs the send and adds an open pixel (admin Emails page). */
  subscriptionId?: string
}

function escapeHtml(s: string | undefined | null): string {
  if (!s) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function money(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(Number(n))) return ''
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Number(n))
}

function compsToEmailShape(comps: CmaComparable[] | HomeValueEmailComp[]): HomeValueEmailComp[] {
  return (comps || []).slice(0, 5).map((c) => ({
    address: c.address,
    soldPrice: c.soldPrice,
    beds: c.beds,
    baths: c.baths,
    sqft: c.sqft,
    soldDate: c.soldDate,
    distanceMi: c.distanceMi,
    photoUrl: c.photoUrl,
  }))
}

/** Format soldDate as MM/DD/YYYY for the image badge. */
function formatSoldOn(soldDate?: string): string | null {
  if (!soldDate) return null
  const ms = Date.parse(soldDate)
  if (!Number.isFinite(ms)) return null
  const d = new Date(ms)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const yyyy = d.getUTCFullYear()
  return `${mm}/${dd}/${yyyy}`
}

function buildCompRows(comps: HomeValueEmailComp[]): string {
  if (!comps.length) {
    return `<p style="margin:0;color:${MUTED};font-size:14px">Comparable sales were used for this estimate.</p>`
  }
  return comps
    .map((c, i) => {
      const facts = [
        c.beds != null ? `${c.beds} bd` : null,
        c.baths != null ? `${c.baths} ba` : null,
        c.sqft != null ? `${c.sqft.toLocaleString('en-US')} sq` : null,
      ]
        .filter(Boolean)
        .join(' · ')
      const soldOn = formatSoldOn(c.soldDate)
      const soldBadge = soldOn
        ? `<div style="position:absolute;bottom:12px;right:12px;background:rgba(0,0,0,0.72);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;padding:7px 12px;border-radius:999px;line-height:1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">SOLD ON ${escapeHtml(soldOn)}</div>`
        : ''
      const photoInner = c.photoUrl
        ? `<img src="${escapeHtml(c.photoUrl)}" alt="" width="512" style="display:block;width:100%;height:auto;max-height:280px;object-fit:cover;border:0;border-radius:12px 12px 0 0" />`
        : `<div style="width:100%;height:180px;background:#e5e7eb;border-radius:12px 12px 0 0"></div>`
      const topPad = i === 0 ? '0' : '24px'
      return `<tr>
  <td style="padding:${topPad} 0 0;vertical-align:top">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td style="padding:0;line-height:0;font-size:0">
          <div style="position:relative;display:block">
            ${photoInner}
            ${soldBadge}
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 0 0">
          <div style="font-size:22px;font-weight:700;color:${NAVY};line-height:1.2">${escapeHtml(money(c.soldPrice))}</div>
          ${facts ? `<div style="font-size:14px;color:${NAVY};margin-top:6px;line-height:1.3">${escapeHtml(facts)}</div>` : ''}
          <div style="font-size:14px;color:${MUTED};margin-top:4px;line-height:1.3">${escapeHtml(c.address)}</div>
        </td>
      </tr>
    </table>
  </td>
</tr>`
    })
    .join('')
}

export function buildHomeValueEmailHtml(payload: HomeValueEmailPayload): {
  subject: string
  html: string
  text: string
} {
  const brand = backendTenant.brand
  const siteUrl = brand.siteUrl.replace(/\/$/, '')
  const comps = compsToEmailShape(payload.comparables)
  const viewUrl = (payload.viewUrl || `${siteUrl}/home-value`).trim()
  const ctaLabel = payload.isUpdate ? 'VIEW UPDATED VALUE' : 'VIEW YOUR VALUE'

  const subjectBase = payload.isUpdate
    ? `Updated home value for ${payload.propertyAddress}`
    : `Your home value estimate for ${payload.propertyAddress}`
  const subject = payload.isTest ? `[TEST] ${subjectBase}` : subjectBase

  const greeting = payload.toName ? `Hi ${escapeHtml(payload.toName.split(' ')[0])},` : 'Hi,'
  const nearLabel =
    payload.propertyAddress.trim().split(',')[0]?.trim() || payload.propertyAddress.trim() || 'Your Home'
  const leadLine = payload.isUpdate
    ? 'See how your home valuation has changed.'
    : 'See your home valuation based on recent comparable sales.'

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /></head>
<body style="margin:0;padding:0;background:${BODY_BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BODY_BG};padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background:#fff;border-radius:8px;overflow:hidden;border:1px solid ${CARD_BORDER}">
        <tr>
          <td style="background:${NAVY};padding:20px 24px">
            <div style="color:#fff;font-size:18px;font-weight:700">${escapeHtml(brand.siteName)}</div>
            <div style="color:rgba(255,255,255,0.7);font-size:12px;margin-top:4px">${escapeHtml(brand.teamName)}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 24px">
            <p style="margin:0 0 8px;font-size:15px;color:${NAVY}">${greeting}</p>
            <p style="margin:0 0 8px;font-size:14px;color:${NAVY};line-height:1.5">${escapeHtml(leadLine)}</p>
            <p style="margin:0 0 20px;font-size:14px;color:${MUTED};line-height:1.5">
              Please reach out with any questions you may have about your home and market trends we're seeing in your neighborhood.
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px">
              <tr>
                <td align="center" bgcolor="${CTA_BG}" style="background:${CTA_BG};border-radius:6px">
                  <a href="${escapeHtml(viewUrl)}" style="display:block;padding:14px 24px;font-size:14px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#ffffff;text-decoration:none;border-radius:6px">
                    ${ctaLabel}
                  </a>
                </td>
              </tr>
            </table>
            <h2 style="margin:32px 0 16px;font-size:20px;font-weight:700;color:${NAVY};line-height:1.3">Recently Sold Near ${escapeHtml(nearLabel)}</h2>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              ${buildCompRows(comps)}
            </table>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px">
              <tr>
                <td align="center">
                  <a href="${escapeHtml(siteUrl)}/contact" style="display:inline-block;background:${GOLD};color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:6px">
                    Schedule a Free Consultation
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 24px;background:#fafafa;border-top:1px solid ${CARD_BORDER}">
            <p style="margin:0;font-size:11px;color:${MUTED};line-height:1.5;text-align:center">
              This estimate is informational and not an appraisal.
              <a href="${escapeHtml(payload.unsubscribeUrl)}" style="color:${MUTED}">Unsubscribe from home value updates</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
  ${payload.subscriptionId && !payload.isTest ? openPixelTag(siteUrl, { email: payload.toEmail, campaign: sendCampaign('home_value', payload.subscriptionId) }) : ''}
</body>
</html>`

  const textLines = [
    greeting.replace(/&[^;]+;/g, ''),
    '',
    leadLine,
    '',
    "Please reach out with any questions you may have about your home and market trends we're seeing in your neighborhood.",
    '',
    `${ctaLabel}: ${viewUrl}`,
  ]
  if (comps.length) {
    textLines.push('', `Recently Sold Near ${nearLabel}:`)
    for (const c of comps) {
      const soldOn = formatSoldOn(c.soldDate)
      textLines.push(
        `- ${money(c.soldPrice)}${soldOn ? ` (sold ${soldOn})` : ''}: ${c.address}`,
      )
    }
  }
  textLines.push(
    '',
    `Contact us: ${siteUrl}/contact`,
    `Unsubscribe: ${payload.unsubscribeUrl}`,
    '',
    brand.siteName,
  )

  return { subject, html, text: textLines.join('\n') }
}

export async function sendHomeValueEmail(
  payload: HomeValueEmailPayload,
): Promise<{ messageId: string | null; skipped?: string }> {
  const { subject, html, text } = buildHomeValueEmailHtml(payload)
  const result = await sendgridService.send({
    to: { email: payload.toEmail, name: payload.toName },
    fromName: backendTenant.brand.teamName,
    subject,
    html,
    text,
  })
  if (payload.subscriptionId && !payload.isTest && !result.skipped) {
    await logEmailSend({
      type: 'home_value',
      refId: payload.subscriptionId,
      email: payload.toEmail,
      subject,
      isUpdate: Boolean(payload.isUpdate),
      messageId: result.messageId,
      sentAt: new Date(),
    }).catch(() => undefined) // logging never blocks the email
  }
  return result
}
