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

const money = (n?: number) => (n && n > 0 ? `$${Math.round(n).toLocaleString('en-US')}` : '')

/** The Friday open house email. */
export function buildOpenHouseEmail(input: {
  firstName?: string
  stopUrl: string
  saved: Home[]
  matches: Home[]
  more: number
}): { subject: string; html: string; text: string } {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const team = backendTenant.brand.teamName
  const stopUrl = input.stopUrl
  const card = (h: Home) => {
    const url = `${site}/listing/${encodeURIComponent(h.mlsNumber)}`
    const img = h.imageUrl
      ? `<a href="${url}"><img src="${escapeHtml(h.imageUrl)}" alt="" width="512" style="display:block;width:100%;height:200px;object-fit:cover;border:0;" /></a>`
      : ''
    const times = h.openHouses.map((o) => `<div style="font-size:14px;font-weight:700;color:#7d6824;">Open ${escapeHtml(o.label)}</div>`).join('')
    return `<div style="border:1px solid #ebe7db;border-radius:8px;overflow:hidden;margin:0 0 16px;">
      ${img}
      <div style="padding:12px 14px;">
        ${times}
        <div style="font-weight:700;font-size:17px;color:#0F1621;margin-top:6px;">${escapeHtml(money(h.price) || 'Price on request')}</div>
        <div style="font-size:14px;color:#333;">${escapeHtml(h.addressLine)}</div>
        <div style="font-size:12px;color:#777;">${escapeHtml([h.cityLine, h.details].filter(Boolean).join(' · '))}</div>
        <div style="margin-top:10px;">
          <a href="${url}" style="display:inline-block;background:#0F1621;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:9px 12px;border-radius:6px;margin:0 6px 6px 0;">View home</a>
          <a href="${url}#contact-form" style="display:inline-block;border:1px solid #7d6824;color:#7d6824;text-decoration:none;font-weight:700;font-size:13px;padding:8px 12px;border-radius:6px;margin:0 0 6px;">Book a private showing</a>
        </div>
      </div>
    </div>`
  }
  const section = (title: string, homes: Home[]) =>
    homes.length
      ? `<h2 style="font-size:17px;margin:22px 0 12px;color:#0F1621;">${escapeHtml(title)}</h2>${homes.map(card).join('')}`
      : ''
  const count = input.saved.length + input.matches.length
  const hi = input.firstName ? `Hi ${escapeHtml(input.firstName)},` : 'Hi,'
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f7f5ef;font-family:Georgia,serif;">
    <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ebe7db;">
      <div style="background:#0F1621;color:#fff;padding:20px 24px;">
        <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#7d6824;">${escapeHtml(team)}</div>
        <div style="font-size:22px;font-weight:700;margin-top:6px;">Open houses this weekend</div>
      </div>
      <div style="padding:20px 24px 24px;">
        <p style="margin:0 0 10px;font-size:15px;line-height:1.5;color:#333;">${hi} here are this weekend's open houses picked for you.</p>
        <p style="margin:0;font-size:13px;line-height:1.5;color:#666;background:#f7f5ef;padding:10px 12px;border-radius:6px;">Open houses sometimes change or get cancelled. Confirm before you go, or book a private showing at a time that works for you.</p>
        ${section('Homes you saved', input.saved)}
        ${section('Matching your searches', input.matches)}
        ${input.more > 0 ? `<p style="font-size:14px;color:#333;">Plus ${input.more} more. <a href="${site}/open-houses" style="color:#7d6824;">See all open houses</a></p>` : ''}
        <p style="margin:20px 0 0;font-size:12px;color:#888;">You get this because you have saved homes or searches on ${escapeHtml(team)}. <a href="${escapeHtml(stopUrl)}" style="color:#888;">Stop open house emails</a> (your other alerts keep coming).</p>
      </div>
    </div>
  </body></html>`
  const line = (h: Home) =>
    `${h.openHouses.map((o) => `Open ${o.label}`).join('; ')}\n${money(h.price)} ${h.addressLine}, ${h.cityLine}\n${site}/listing/${h.mlsNumber}`
  const text = [
    `${hi} here are this weekend's open houses picked for you.`,
    'Open houses sometimes change or get cancelled. Confirm before you go, or book a private showing.',
    input.saved.length ? `HOMES YOU SAVED\n\n${input.saved.map(line).join('\n\n')}` : '',
    input.matches.length ? `MATCHING YOUR SEARCHES\n\n${input.matches.map(line).join('\n\n')}` : '',
    input.more > 0 ? `Plus ${input.more} more: ${site}/open-houses` : '',
    `Stop open house emails: ${stopUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { subject: openHouseSubject(count, input.saved.length > 0), html, text }
}
