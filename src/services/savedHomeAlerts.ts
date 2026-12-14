/**
 * Saved-home alerts: email a buyer when a home they saved drops in price,
 * goes under contract, sells, or comes back on the market.
 *
 * The sign-up popup offers "Get an alert if this home drops in price or goes
 * under contract" and saves that home on sign-up; this job keeps the promise.
 * Each saved home keeps the last price and status we told the buyer about
 * (alertPrice / alertStatus, starting from the price at save). Every run
 * fetches the current listings in batches of 50 and sends one email per buyer
 * listing every change. Price increases and other status changes only move
 * the baseline. Stop link: /backend/saved-search-alerts/stop/<token>
 * (campaign "saved-homes"), plus the admin switch "savedHomeAlerts".
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { emailEnabled } from './emailSwitches.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient } from './emailAgent.js'
import { brandEmail, button, esc, homeCard, paragraph } from './emailLayout.js'
import { listingsService, logger, sendgridService } from './instances.js'
import {
  describeChange,
  detectChange,
  savedHomesSubject,
  type CurrentListing,
  type SavedHome,
  type SavedHomeChange,
} from './savedHomeChanges.js'

export const SAVED_HOMES_CAMPAIGN = 'saved-homes'
/** Saved homes older than this are not checked. */
const MAX_AGE_DAYS = 365
const CHUNK = 50

function toCurrent(raw: Record<string, unknown>): CurrentListing | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const a = (raw['address'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'] || a['streetDirection'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .map(String)
  const unit = a['unitNumber'] || a['unitNum']
  if (unit) street.push(`#${unit}`)
  const images = raw['images']
  const first = Array.isArray(images) ? images[0] : undefined
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) || undefined : undefined)
  return {
    mlsNumber,
    listPrice: num(raw['listPrice']),
    soldPrice: num(raw['soldPrice']),
    standardStatus: typeof raw['standardStatus'] === 'string' ? (raw['standardStatus'] as string) : undefined,
    addressLine: street.join(' ') || `Listing ${mlsNumber}`,
    cityLine: [a['city'], a['state']].filter(Boolean).map(String).join(', '),
    imageUrl:
      typeof first === 'string' ? (first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=medium`) : undefined,
  }
}

async function fetchCurrent(mlsNumbers: string[]): Promise<Map<string, CurrentListing>> {
  const out = new Map<string, CurrentListing>()
  for (let i = 0; i < mlsNumbers.length; i += CHUNK) {
    const chunk = mlsNumbers.slice(i, i + CHUNK)
    try {
      const result = (await listingsService.search({
        mlsNumber: chunk,
        status: [RplStatus.A, RplStatus.U],
        resultsPerPage: chunk.length,
        listings: true,
      } as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
      for (const raw of result.listings || []) {
        const cur = toCurrent(raw)
        if (cur) out.set(cur.mlsNumber, cur)
      }
    } catch (err) {
      logger.warn({ err, data: { count: chunk.length } }, '[savedHomeAlerts] listing fetch failed')
    }
  }
  return out
}

export function savedHomesStopUrl(email: string): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const token = signEngagementToken({ email, purpose: 'stop', campaign: SAVED_HOMES_CAMPAIGN, ttlDays: 400 })
  return `${site}/backend/saved-search-alerts/stop/${encodeURIComponent(token)}`
}

async function sendEmail(
  email: string,
  firstName: string | undefined,
  items: { change: SavedHomeChange; home: CurrentListing }[],
): Promise<boolean> {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const stopUrl = savedHomesStopUrl(email)
  const cards = items
    .map(({ change, home }) =>
      homeCard({
        url: `${site}/listing/${encodeURIComponent(home.mlsNumber)}`,
        imageUrl: home.imageUrl,
        goldBadges: ['Saved'],
        headline: describeChange(change),
        addressLine: home.addressLine,
        cityLine: home.cityLine,
      }),
    )
    .join('')
  const hi = firstName ? `Hi ${esc(firstName)},` : 'Hi,'
  const agent = await agentForRecipient(email)
  const html = brandEmail({
    agent,
    unsubscribeAll: unsubscribeAllUrl(email),
    headline: items.length > 1 ? `${items.length} of your saved homes changed` : 'A home you saved changed',
    body: paragraph(`${hi} here’s what changed.`) + cards + button('See my saved homes', `${site}/favorites`),
    why: `You get these because you saved these homes on ${backendTenant.brand.domainDisplay}.`,
    stop: { url: stopUrl, label: 'Stop saved-home alerts' },
  })
  const text = [
    `${hi} here's what changed on your saved homes.`,
    ...items.map(({ change, home }) => `${describeChange(change)}: ${home.addressLine}, ${home.cityLine}\n${site}/listing/${home.mlsNumber}`),
    `See my saved homes: ${site}/favorites`,
    `Stop saved-home alerts: ${stopUrl}`,
  ].join('\n\n')
  const sent = await sendgridService.send({
    to: { email, name: firstName },
    fromName: agent.name,
    marketing: true,
    subject: savedHomesSubject(items),
    html,
    text,
    customHeaders: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    customArgs: { alertType: SAVED_HOMES_CAMPAIGN },
  })
  return !sent.skipped
}

export async function processSavedHomeAlerts(opts: { dryRun?: boolean } = {}): Promise<{
  users: number
  homes: number
  emails: number
  changes: number
  skipped?: string
}> {
  const empty = { users: 0, homes: 0, emails: 0, changes: 0 }
  if (!(await emailEnabled('savedHomeAlerts'))) return { ...empty, skipped: 'switch_off' }

  const users = await SiteUserModel.find({ 'favorites.0': { $exists: true }, savedHomeAlertsOff: { $ne: true } })
    .select('email name favorites')
    .lean()
  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000
  const recent = (favs: unknown[]): SavedHome[] =>
    (favs as SavedHome[]).filter(
      (f) => f && typeof f.mlsNumber === 'string' && (!f.savedAt || Date.parse(f.savedAt) >= cutoff),
    )

  const mls = [...new Set(users.flatMap((u) => recent(u.favorites || []).map((f) => f.mlsNumber)))]
  const current = await fetchCurrent(mls)
  const result = { users: users.length, homes: mls.length, emails: 0, changes: 0 }

  for (const user of users) {
    const items: { change: SavedHomeChange; home: CurrentListing }[] = []
    const baselines: { mlsNumber: string; price?: number; status: string }[] = []
    for (const fav of recent(user.favorites || [])) {
      const home = current.get(fav.mlsNumber)
      if (!home?.standardStatus) continue
      const change = detectChange(fav, home)
      if (change) items.push({ change, home })
      const price = home.listPrice ?? fav.alertPrice ?? fav.price
      if (change || price !== (fav.alertPrice ?? fav.price) || home.standardStatus !== (fav.alertStatus ?? 'Active')) {
        baselines.push({ mlsNumber: fav.mlsNumber, price, status: home.standardStatus })
      }
    }
    result.changes += items.length
    if (opts.dryRun) continue
    try {
      if (items.length) {
        if (await sendEmail(user.email, user.name?.split(' ')[0], items)) result.emails++
      }
      for (const b of baselines) {
        await SiteUserModel.updateOne(
          { _id: user._id, 'favorites.mlsNumber': b.mlsNumber },
          { $set: { 'favorites.$.alertPrice': b.price, 'favorites.$.alertStatus': b.status } },
        )
      }
    } catch (err) {
      logger.error({ err, data: { userId: String(user._id) } }, '[savedHomeAlerts] user failed')
    }
  }
  return result
}

/** "Stop saved-home alerts" from the email. */
export async function stopSavedHomeAlerts(email: string): Promise<boolean> {
  const res = await SiteUserModel.updateOne({ email: email.toLowerCase() }, { $set: { savedHomeAlertsOff: true } })
  return res.matchedCount > 0
}
