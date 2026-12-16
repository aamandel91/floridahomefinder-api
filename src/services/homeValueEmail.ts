/**
 * Home-value valuation email (initial + biweekly updates) with sold comps.
 * Dollar estimate is omitted from the body — CTA links to the full report.
 */

import { tenant as backendTenant } from '../config/tenant.config.js'
import type { CmaComparable } from './cma.js'
import { sendgridService } from './instances.js'
import { openPixelTag } from './emailEngagement.js'
import { logEmailSend, sendCampaign } from './emailSendLog.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient, type EmailAgent } from './emailAgent.js'
import { BLACK, brandEmail, button, esc, GOLD_TEXT, homeCard, LINE, paragraph, SANS, sectionTitle, SERIF } from './emailLayout.js'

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
  /** Footer and From name; sendHomeValueEmail looks it up when missing. */
  agent?: EmailAgent
  /** Site buyers looking for a home like this one (3+ only; else omitted). */
  buyers?: number | null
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

function soldLabel(soldDate?: string): string | undefined {
  const ms = soldDate ? Date.parse(soldDate) : NaN
  if (!Number.isFinite(ms)) return undefined
  return `Sold ${new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
}

function buildCompCards(comps: HomeValueEmailComp[], viewUrl: string): string {
  if (!comps.length) return paragraph('Comparable sales were used for this estimate.', true)
  return comps
    .map((c) => {
      const facts = [
        c.beds != null ? `${c.beds} bd` : null,
        c.baths != null ? `${c.baths} ba` : null,
        c.sqft != null ? `${c.sqft.toLocaleString('en-US')} sqft` : null,
        c.distanceMi != null ? `${c.distanceMi.toFixed(1)} mi away` : null,
      ]
        .filter(Boolean)
        .join(' · ')
      const sold = soldLabel(c.soldDate)
      return homeCard({
        url: viewUrl,
        imageUrl: c.photoUrl,
        badges: [sold || 'Sold'],
        headline: money(c.soldPrice),
        details: facts,
        addressLine: c.address,
        buttonLabel: '',
      })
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
  const ctaLabel = payload.isUpdate ? 'See my updated report' : 'See my full report'

  const subjectBase = payload.isUpdate
    ? `Updated home value for ${payload.propertyAddress}`
    : `Your home value estimate for ${payload.propertyAddress}`
  const subject = payload.isTest ? `[TEST] ${subjectBase}` : subjectBase

  const greeting = payload.toName ? `Hi ${esc(payload.toName.split(' ')[0])},` : 'Hi,'
  const nearLabel =
    payload.propertyAddress.trim().split(',')[0]?.trim() || payload.propertyAddress.trim() || 'Your Home'
  const leadLine = payload.isUpdate
    ? 'here’s your updated home value, based on the latest nearby sales.'
    : 'here’s your home value, based on recent nearby sales.'

  const change =
    payload.isUpdate && payload.previousValue && payload.previousValue > 0
      ? payload.value - payload.previousValue
      : null
  const changeLine =
    change == null
      ? ''
      : change === 0
        ? 'No change since your last update.'
        : `${change > 0 ? 'Up' : 'Down'} ${money(Math.abs(change))} since your last update.`
  const valueBox = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-collapse:collapse;margin:0 0 22px;">
      <tr><td style="padding:22px 20px;text-align:center;">
        <div style="font-family:${SERIF};font-style:italic;font-size:22px;color:${BLACK};">Estimated value</div>
        <div style="font-family:${SANS};font-size:40px;font-weight:600;color:${BLACK};line-height:1.15;margin:6px 0 4px;">${esc(money(payload.value))}</div>
        <div style="font-family:${SANS};font-size:15px;color:#555555;">Likely range ${esc(money(payload.low))} to ${esc(money(payload.high))}</div>
        ${changeLine ? `<div style="font-family:${SANS};font-size:15px;font-weight:600;color:${GOLD_TEXT};margin:8px 0 0;">${esc(changeLine)}</div>` : ''}
        <div style="font-family:${SANS};font-size:14px;color:#333333;margin:10px 0 0;">${esc(payload.propertyAddress)}</div>
      </td></tr>
    </table>`
  const buyersLine =
    payload.buyers && payload.buyers >= 3
      ? `${payload.buyers} buyers on ${brand.siteName} are looking for a home like yours right now.`
      : ''
  const body = [
    paragraph(`${greeting} ${esc(leadLine)}`),
    valueBox,
    buyersLine
      ? `<div style="font-family:${SANS};font-size:16px;color:${BLACK};text-align:center;margin:0 0 22px;"><span style="font-family:${SERIF};font-style:italic;font-size:30px;color:${GOLD_TEXT};">${payload.buyers}</span> ${esc(buyersLine.replace(/^\d+ /, ''))}</div>`
      : '',
    button(payload.isUpdate ? 'See my updated report' : 'See my full report', viewUrl),
    `<div style="height:26px;line-height:26px;font-size:0;">&nbsp;</div>`,
    sectionTitle(`Recently sold near ${nearLabel}`),
    buildCompCards(comps, viewUrl),
    paragraph('Questions about your home or what we’re seeing in your neighborhood? We’re happy to talk.', true),
    button('Talk to our team', `${siteUrl}/contact`, false),
    payload.subscriptionId && !payload.isTest
      ? openPixelTag(siteUrl, { email: payload.toEmail, campaign: sendCampaign('home_value', payload.subscriptionId) })
      : '',
  ].join('')
  const html = brandEmail({
    agent: payload.agent,
    unsubscribeAll: payload.isUpdate ? unsubscribeAllUrl(payload.toEmail) : undefined,
    headline: payload.isUpdate ? 'Your updated home value' : 'Your home value estimate',
    body,
    why: 'This estimate is informational and not an appraisal.',
    stop: { url: payload.unsubscribeUrl, label: 'Unsubscribe from home value updates' },
  })

  const textLines = [
    greeting.replace(/&[^;]+;/g, ''),
    '',
    leadLine,
    '',
    `Estimated value: ${money(payload.value)} (likely ${money(payload.low)} to ${money(payload.high)})`,
    ...(changeLine ? [changeLine] : []),
    ...(buyersLine ? [buyersLine] : []),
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
  const agent = payload.agent || (await agentForRecipient(payload.toEmail))
  const { subject, html, text } = buildHomeValueEmailHtml({ ...payload, agent })
  const result = await sendgridService.send({
    to: { email: payload.toEmail, name: payload.toName },
    fromName: agent.name,
    // The first report was asked for; the every-14-days updates are marketing.
    marketing: payload.isUpdate === true,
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
