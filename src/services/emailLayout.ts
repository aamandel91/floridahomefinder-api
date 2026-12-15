/**
 * The shared Mandel Team email look (Andy 2026-12-14: every email on brand).
 * Black / white / gold, Jost + Cormorant italic, square corners, team logo,
 * one footer. Matches the approved Friday open house email.
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import type { EmailAgent } from './emailAgent.js'

export const BLACK = '#0B0B0B'
export const WHITE = '#FFFFFF'
export const GOLD = '#B19A55'
export const GOLD_TEXT = '#7A6630'
export const LINE = '#E6E1D3'
export const SANS = `'Jost',Helvetica,Arial,sans-serif`
export const SERIF = `'Cormorant Garamond',Georgia,'Times New Roman',serif`
export const TEAM_PHONE = '(954) 280-5673'

export function esc(s: string | number | undefined | null): string {
  if (s == null) return ''
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export const siteUrl = () => backendTenant.brand.siteUrl.replace(/\/$/, '')

/** Which website an email speaks for (default: this backend's own site). */
export type EmailBrand = { siteUrl: string; domainDisplay: string }

const defaultBrand = (): EmailBrand => ({ siteUrl: siteUrl(), domainDisplay: backendTenant.brand.domainDisplay })

export function button(label: string, url: string, primary = true): string {
  return `<a href="${esc(url)}" style="display:block;margin:8px 0 0;border:1px solid ${BLACK};background:${primary ? BLACK : WHITE};color:${primary ? WHITE : BLACK};text-align:center;text-decoration:none;font-family:${SANS};font-size:16px;font-weight:600;letter-spacing:0.04em;padding:14px 12px;">${esc(label)}</a>`
}

export function paragraph(html: string, muted = false): string {
  return `<p style="font-family:${SANS};margin:0 0 14px;font-size:${muted ? 14 : 16}px;line-height:1.55;color:${muted ? '#555555' : '#333333'};">${html}</p>`
}

export function sectionTitle(title: string): string {
  return `<div style="font-family:${SERIF};font-style:italic;font-size:26px;color:${BLACK};text-align:center;margin:8px 0 18px;">${esc(title)}</div>`
}

export function badge(label: string, gold = false): string {
  return `<span style="display:inline-block;background:${gold ? GOLD : BLACK};color:${gold ? BLACK : WHITE};font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;padding:5px 9px;margin:0 6px 0 0;">${esc(label)}</span>`
}

/** A listing photo card, the same card the open house email uses. */
export function homeCard(h: {
  url: string
  imageUrl?: string
  alt?: string
  badges?: string[]
  goldBadges?: string[]
  headline: string
  /** Gold line above the price, e.g. "Price dropped $30,000". */
  kicker?: string
  details?: string
  addressLine: string
  cityLine?: string
  buttonLabel?: string
}): string {
  const photo = h.imageUrl
    ? `<a href="${esc(h.url)}" style="display:block;text-decoration:none;"><img src="${esc(h.imageUrl)}" alt="${esc(h.alt || h.addressLine)}" width="510" style="display:block;width:100%;height:auto;max-height:340px;object-fit:cover;border:0;" /></a>`
    : ''
  const badges = [...(h.goldBadges || []).map((b) => badge(b, true)), ...(h.badges || []).map((b) => badge(b))].join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};margin:0 0 24px;border-collapse:collapse;">
      <tr><td style="padding:0;">
        ${photo}
        ${badges ? `<div style="padding:${photo ? '12px 20px 0' : '18px 20px 0'};">${badges}</div>` : ''}
      </td></tr>
      <tr><td style="padding:14px 20px 20px;">
        ${h.kicker ? `<div style="font-family:${SANS};font-size:15px;font-weight:600;color:${GOLD_TEXT};margin:0 0 4px;">${esc(h.kicker)}</div>` : ''}
        <div style="font-family:${SANS};font-size:26px;font-weight:600;color:${BLACK};line-height:1.2;">${esc(h.headline)}</div>
        ${h.details ? `<div style="font-family:${SANS};font-size:15px;color:#333333;margin:4px 0 0;">${esc(h.details)}</div>` : ''}
        <div style="font-family:${SANS};font-size:15px;line-height:1.45;margin:6px 0 0;"><a href="${esc(h.url)}" style="color:${GOLD_TEXT};text-decoration:none;">${esc(h.addressLine)}${h.cityLine ? `<br />${esc(h.cityLine)}` : ''}</a></div>
        ${h.buttonLabel === '' ? '' : `<div style="margin:8px 0 0;">${button(h.buttonLabel || 'See listing', h.url, false)}</div>`}
      </td></tr>
    </table>`
}

/** Campaign for "Unsubscribe from all" stop links (SiteUser.emailOptOut). */
export const ALL_EMAILS_CAMPAIGN = 'all'

function agentCard(a: EmailAgent): string {
  const photo = a.headshotUrl
    ? `<td width="84" valign="top" style="padding:0 16px 0 0;"><img src="${esc(a.headshotUrl)}" alt="${esc(a.name)}" width="84" height="84" style="display:block;width:84px;height:84px;object-fit:cover;border:0;" /></td>`
    : ''
  const line = (html: string) => `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:#333333;">${html}</div>`
  const digits = a.phone?.replace(/\D/g, '')
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 16px;border-collapse:collapse;text-align:left;"><tr>
      ${photo}
      <td valign="middle">
        <div style="font-family:${SERIF};font-style:italic;font-size:22px;color:${BLACK};line-height:1.2;">${esc(a.name)}</div>
        ${a.title ? line(esc(a.title)) : ''}
        ${a.phone ? line(`<a href="tel:${esc(digits)}" style="color:${BLACK};text-decoration:none;">${esc(a.phone)}</a>`) : ''}
        ${a.email ? line(`<a href="mailto:${esc(a.email)}" style="color:${GOLD_TEXT};text-decoration:none;">${esc(a.email)}</a>`) : ''}
      </td>
    </tr></table>`
}

/** The footer every email shares: agent (or team), brokerage, address, why, stop links. */
export function brandFooter(opts: {
  agent?: EmailAgent
  why?: string
  stop?: { url: string; label: string }
  /** unsubscribeAllUrl(recipient): adds "Unsubscribe from all emails". Marketing emails only. */
  unsubscribeAll?: string
  brand?: EmailBrand
}): string {
  const { siteUrl: site, domainDisplay } = opts.brand || defaultBrand()
  const { teamName: team, brokerage } = backendTenant.brand
  const address = backendTenant.contact.postalAddress
  const links = [
    opts.stop ? `<a href="${esc(opts.stop.url)}" style="color:#777777;">${esc(opts.stop.label)}</a>` : '',
    opts.unsubscribeAll
      ? `<a href="${esc(opts.unsubscribeAll)}" style="color:#777777;">Unsubscribe from all emails</a>`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const note = [opts.why ? esc(opts.why) : '', links].filter(Boolean).join('<br />')
  return `<div style="border-top:1px solid ${LINE};margin:28px 0 0;padding:22px 0 0;text-align:center;font-family:${SANS};">
        ${opts.agent ? agentCard(opts.agent) : `<div style="font-family:${SERIF};font-style:italic;font-size:20px;color:${BLACK};">${esc(team)}</div>`}
        <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:${GOLD_TEXT};margin:4px 0 6px;">${opts.agent ? `${esc(team)} · ` : ''}${esc(brokerage)} · <a href="${site}" style="color:${GOLD_TEXT};text-decoration:none;">${esc(domainDisplay)}</a></div>
        ${opts.agent ? '' : `<div style="font-size:13px;color:#555555;margin:0 0 6px;">${TEAM_PHONE}</div>`}
        ${address ? `<div style="font-size:12px;color:#777777;margin:0 0 14px;">${esc(address)}</div>` : '<div style="height:8px;line-height:8px;font-size:0;">&nbsp;</div>'}
        ${note ? `<p style="margin:0;font-size:12px;line-height:1.55;color:#777777;">${note}</p>` : ''}
      </div>`
}

/**
 * The whole email: headline, logo, gold rule, body, footer.
 * `why` says why they get it; `stop` adds the stop link under it.
 */
export function brandEmail(opts: {
  headline: string
  body: string
  why?: string
  stop?: { url: string; label: string }
  agent?: EmailAgent
  unsubscribeAll?: string
  /** Short line shown in the inbox preview. */
  preheader?: string
  brand?: EmailBrand
}): string {
  const site = (opts.brand || defaultBrand()).siteUrl
  const { teamName: team } = backendTenant.brand
  // The team logo is hosted on this backend's own site for every brand.
  const logo = `${siteUrl()}/brand/mandel-team-logo-two-color-black-960.png`
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
  <link href="https://fonts.googleapis.com/css2?family=Jost:wght@400;600&family=Cormorant+Garamond:ital,wght@1,500&display=swap" rel="stylesheet" />
  </head><body style="margin:0;padding:0;background:${WHITE};">
    ${opts.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(opts.preheader)}</div>` : ''}
    <div style="max-width:560px;margin:0 auto;padding:28px 20px 32px;background:${WHITE};">
      <div style="font-family:${SANS};font-size:30px;font-weight:600;line-height:1.2;color:${BLACK};margin:0 0 28px;">${esc(opts.headline)}</div>
      <div style="text-align:center;margin:0 0 6px;"><a href="${site}"><img src="${logo}" alt="${esc(team)}" width="200" style="display:inline-block;width:200px;height:auto;border:0;" /></a></div>
      <div style="width:48px;height:2px;background:${GOLD};margin:18px auto 22px;line-height:2px;font-size:0;">&nbsp;</div>
      ${opts.body}
      ${brandFooter(opts)}
    </div>
  </body></html>`
}

/** Headline, a few lines, one button: sign-in, reset, confirmations. */
export function noteEmail(opts: {
  headline: string
  paragraphs: string[]
  button?: { label: string; url: string }
  after?: string[]
  why?: string
  stop?: { url: string; label: string }
  agent?: EmailAgent
}): string {
  const body = [
    ...opts.paragraphs.map((p) => paragraph(p)),
    opts.button ? `<div style="margin:6px 0 18px;">${button(opts.button.label, opts.button.url)}</div>` : '',
    ...(opts.after || []).map((p) => paragraph(p, true)),
  ].join('')
  return brandEmail({ headline: opts.headline, body, why: opts.why, stop: opts.stop, agent: opts.agent })
}
