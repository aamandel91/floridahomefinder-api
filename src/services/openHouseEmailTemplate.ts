/**
 * The Friday open house email's HTML and text (see openHouseEmail.ts).
 * No listing-agent info: the IDX listing page carries it (Andy 2026-12-14).
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { openHouseSubject, type WeekendOpenHouse } from './openHouseWeekend.js'

export type Home = {
  mlsNumber: string
  price?: number
  addressLine: string
  cityLine: string
  details: string
  imageUrl?: string
  openHouses: WeekendOpenHouse[]
}

function escapeHtml(s: string | undefined | null): string {
  if (!s) return ''
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Mandel Team brand colours.
const BLACK = '#0B0B0B'
const WHITE = '#FFFFFF'
const GOLD = '#B19A55'
const GOLD_TEXT = '#7A6630'
const LINE = '#E6E1D3'

const money = (n?: number) => (n && n > 0 ? `$${Math.round(n).toLocaleString('en-US')}` : '')

/** The Friday open house email. Mandel Team brand: black / white / gold, Jost + Cormorant italic, square corners. */
export function buildOpenHouseEmail(input: {
  firstName?: string
  stopUrl: string
  saved: Home[]
  matches: Home[]
  more: number
}): { subject: string; html: string; text: string } {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const { teamName: team, brokerage, domainDisplay } = backendTenant.brand
  const stopUrl = input.stopUrl
  const sans = `'Jost',Helvetica,Arial,sans-serif`
  const serif = `'Cormorant Garamond',Georgia,'Times New Roman',serif`
  const badge = (label: string, bg: string, fg: string) =>
    `<span style="display:inline-block;background:${bg};color:${fg};font-family:${sans};font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;padding:5px 9px;margin:0 6px 0 0;">${label}</span>`
  const card = (h: Home, saved: boolean) => {
    const url = `${site}/listing/${encodeURIComponent(h.mlsNumber)}`
    const badges = `${saved ? badge('Saved', GOLD, BLACK) : ''}${badge('Open House', BLACK, WHITE)}`
    const photo = h.imageUrl
      ? `<a href="${url}" style="display:block;text-decoration:none;"><img src="${escapeHtml(h.imageUrl)}" alt="${escapeHtml(h.addressLine)}" width="510" style="display:block;width:100%;height:auto;max-height:340px;object-fit:cover;border:0;" /></a>`
      : ''
    const times = h.openHouses
      .map((o) => `<div style="font-family:${sans};font-size:15px;font-weight:600;color:${BLACK};margin:0 0 2px;">Open ${escapeHtml(o.label)}</div>`)
      .join('')
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};margin:0 0 24px;border-collapse:collapse;">
      <tr><td style="padding:0;">
        ${photo}
        <div style="padding:${photo ? '12px 20px 0' : '18px 20px 0'};">${badges}</div>
      </td></tr>
      <tr><td style="padding:14px 20px 20px;">
        <div style="font-family:${sans};font-size:26px;font-weight:600;color:${BLACK};line-height:1.2;">${escapeHtml(money(h.price) || 'Price on request')}</div>
        ${h.details ? `<div style="font-family:${sans};font-size:15px;color:#333333;margin:4px 0 0;">${escapeHtml(h.details)}</div>` : ''}
        <div style="font-family:${sans};font-size:15px;line-height:1.45;margin:6px 0 12px;"><a href="${url}" style="color:${GOLD_TEXT};text-decoration:none;">${escapeHtml(h.addressLine)}<br />${escapeHtml(h.cityLine)}</a></div>
        ${times}
        <a href="${url}" style="display:block;margin:16px 0 0;border:1px solid ${BLACK};color:${BLACK};background:${WHITE};text-align:center;text-decoration:none;font-family:${sans};font-size:16px;font-weight:600;letter-spacing:0.04em;padding:13px 12px;">See listing</a>
        <a href="${url}#contact-form" style="display:block;margin:8px 0 0;background:${BLACK};color:${WHITE};text-align:center;text-decoration:none;font-family:${sans};font-size:16px;font-weight:600;letter-spacing:0.04em;padding:14px 12px;">Book a private showing</a>
      </td></tr>
    </table>`
  }
  const section = (title: string, homes: Home[], saved: boolean) =>
    homes.length
      ? `<div style="font-family:${serif};font-style:italic;font-size:26px;color:${BLACK};text-align:center;margin:8px 0 18px;">${escapeHtml(title)}</div>${homes.map((h) => card(h, saved)).join('')}`
      : ''
  const all = [...input.saved, ...input.matches]
  const count = all.length
  const cities = [...new Set(all.map((h) => h.cityLine.split(',')[0].trim()).filter(Boolean))]
  const where = cities.length === 1 ? `${cities[0]} ` : ''
  const headline = `We found ${count} ${where}open house${count === 1 ? '' : 's'} for you`
  const hi = input.firstName ? `Hi ${escapeHtml(input.firstName)},` : 'Hi,'
  const logo = `${site}/brand/mandel-team-logo-two-color-black-960.png`
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
  <link href="https://fonts.googleapis.com/css2?family=Jost:wght@400;600&family=Cormorant+Garamond:ital,wght@1,500&display=swap" rel="stylesheet" />
  </head><body style="margin:0;padding:0;background:${WHITE};">
    <div style="max-width:560px;margin:0 auto;padding:28px 20px 32px;background:${WHITE};">
      <div style="font-family:${sans};font-size:30px;font-weight:600;line-height:1.2;color:${BLACK};margin:0 0 28px;">${escapeHtml(headline)}</div>
      <div style="text-align:center;margin:0 0 6px;"><a href="${site}"><img src="${logo}" alt="${escapeHtml(team)}" width="200" style="display:inline-block;width:200px;height:auto;border:0;" /></a></div>
      <div style="width:48px;height:2px;background:${GOLD};margin:18px auto 22px;line-height:2px;font-size:0;">&nbsp;</div>
      <p style="font-family:${sans};margin:0 0 12px;font-size:16px;line-height:1.55;color:#333333;">${hi} here are this weekend's open houses picked for you.</p>
      <p style="font-family:${sans};margin:0 0 26px;font-size:14px;line-height:1.55;color:#555555;border-left:2px solid ${GOLD};padding:2px 0 2px 12px;">Open houses sometimes change or get cancelled. Confirm before you go, or book a private showing at a time that works for you.</p>
      ${section('Homes you saved', input.saved, true)}
      ${section('Weekend open houses', input.matches, false)}
      ${input.more > 0 ? `<p style="font-family:${sans};font-size:15px;color:#333333;text-align:center;margin:0 0 8px;">Plus ${input.more} more. <a href="${site}/open-houses" style="color:${GOLD_TEXT};">See all open houses</a></p>` : ''}
      <div style="border-top:1px solid ${LINE};margin:28px 0 0;padding:22px 0 0;text-align:center;font-family:${sans};">
        <div style="font-family:${serif};font-style:italic;font-size:20px;color:${BLACK};">${escapeHtml(team)}</div>
        <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:${GOLD_TEXT};margin:4px 0 14px;">${escapeHtml(brokerage)} · <a href="${site}" style="color:${GOLD_TEXT};text-decoration:none;">${escapeHtml(domainDisplay)}</a></div>
        <p style="margin:0;font-size:12px;line-height:1.55;color:#777777;">You get this because you have saved homes or searches on ${escapeHtml(domainDisplay)}. Information deemed reliable but not guaranteed.<br /><a href="${escapeHtml(stopUrl)}" style="color:#777777;">Stop open house emails</a> (your other alerts keep coming).</p>
      </div>
    </div>
  </body></html>`
  const line = (h: Home) =>
    `${h.openHouses.map((o) => `Open ${o.label}`).join('; ')}\n${money(h.price)} ${h.addressLine}, ${h.cityLine}\n${site}/listing/${h.mlsNumber}`
  const text = [
    `${headline}`,
    `${hi} here are this weekend's open houses picked for you.`,
    'Open houses sometimes change or get cancelled. Confirm before you go, or book a private showing.',
    input.saved.length ? `HOMES YOU SAVED\n\n${input.saved.map(line).join('\n\n')}` : '',
    input.matches.length ? `WEEKEND OPEN HOUSES\n\n${input.matches.map(line).join('\n\n')}` : '',
    input.more > 0 ? `Plus ${input.more} more: ${site}/open-houses` : '',
    `${team} · ${brokerage} · ${domainDisplay}`,
    `Stop open house emails: ${stopUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { subject: openHouseSubject(count, input.saved.length > 0), html, text }
}
