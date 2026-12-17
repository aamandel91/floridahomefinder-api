/**
 * "Email me when homes here sell": a weekly email to owners who signed up on
 * a city, ZIP or neighborhood page, listing the homes that closed there.
 *
 * Each sign-up is one entry in SiteUser.soldAlerts. A run makes one Repliers
 * call per area (boards 175 + 177, closed sales of the last 30 days), drops
 * non-home rows and board duplicates, and sends each subscriber the sales
 * they have not seen yet (first email: last 7 days only). No email when
 * nothing new closed. Stop link: /backend/saved-search-alerts/stop/<token>
 * (campaign "sold-alerts"), plus the admin switch "soldAlerts".
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { NeighborhoodPageModel } from '../models/NeighborhoodPage.js'
import { RplLastStatus, RplStatus } from '../types/repliers.js'
import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { dueThisHour, startOfEasternDay } from './alertTiming.js'
import { lastRunHour, spacedOut } from './recentEmails.js'
import { emailEnabled } from './emailSwitches.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient } from './emailAgent.js'
import { brandEmail, button, esc, homeCard, paragraph } from './emailLayout.js'
import { logger, repliersListings, sendgridService } from './instances.js'
import { countAreaBuyers } from './areaBuyers.js'
import {
  areaKey,
  closingDate,
  homeDetails,
  isHomeSale,
  MAX_HOMES,
  mergeSent,
  pickNewSales,
  soldSubject,
  WINDOW_DAYS,
  type SoldAlert,
  type SoldHome,
} from './soldAlertPicks.js'

export const SOLD_ALERTS_CAMPAIGN = 'sold-alerts'

const BOARD_IDS: number[] = (process.env['APP_DEFAULTS_BOARDIDS'] ?? '175,177').split(',').map(Number).filter(Boolean)

function toSoldHome(raw: Record<string, unknown>): SoldHome | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  const soldPrice = Number(raw['soldPrice'])
  const closedAt = closingDate(raw)
  if (!mlsNumber || !soldPrice || !closedAt || !isHomeSale(raw)) return null
  const a = (raw['address'] || {}) as Record<string, unknown>
  const d = (raw['details'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'] || a['streetDirection'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .map(String)
  const unit = a['unitNumber']
  if (unit) street.push(`#${unit}`)
  const num = (v: unknown) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  return {
    mlsNumber,
    soldPrice,
    closedAt,
    addressLine: street.join(' ') || `Listing ${mlsNumber}`,
    cityLine: [a['city'], a['state'], a['zip']].filter(Boolean).map(String).join(', '),
    beds: num(d['numBedrooms']),
    baths: num(d['numBathrooms']),
    sqft: num(d['sqft']),
  }
}

/** Closed home sales in one area over the last month, one row per MLS number. */
async function fetchAreaSales(alert: SoldAlert, now: Date): Promise<SoldHome[] | null> {
  const where: Record<string, unknown> = {}
  if (alert.kind === 'zip') where['zip'] = [alert.zip]
  else if (alert.kind === 'city') where['city'] = [alert.city]
  else {
    const page = await NeighborhoodPageModel.findOne({ citySlug: alert.citySlug, slug: alert.slug, status: 'approved' })
      .select('cityName mlsNames')
      .lean()
    if (!page?.mlsNames?.length) return null
    where['city'] = [page.cityName]
    where['neighborhood'] = page.mlsNames
  }
  // soldDate on board 175 is the contract day, so look back a little further than the window.
  const minSoldDate = new Date(now.getTime() - (WINDOW_DAYS + 45) * 86_400_000).toISOString().slice(0, 10)
  const resp = (await repliersListings.search({
    boardId: BOARD_IDS,
    type: 'sale',
    status: [RplStatus.U],
    lastStatus: [RplLastStatus.Sld],
    minSoldDate,
    sortBy: 'soldDateDesc',
    resultsPerPage: 100,
    fields: 'mlsNumber,type,soldPrice,soldDate,timestamps,address,details',
    ...where,
  } as never)) as { listings?: Record<string, unknown>[] }
  const byMls = new Map<string, SoldHome>()
  for (const raw of resp.listings || []) {
    const home = toSoldHome(raw)
    if (!home) continue
    const seen = byMls.get(home.mlsNumber)
    // Board copies can differ on the date; keep the later closing.
    if (!seen || home.closedAt > seen.closedAt) byMls.set(home.mlsNumber, home)
  }
  return [...byMls.values()]
}

export function soldAlertsStopUrl(email: string): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const token = signEngagementToken({ email, purpose: 'stop', campaign: SOLD_ALERTS_CAMPAIGN, ttlDays: 400 })
  return `${site}/backend/saved-search-alerts/stop/${encodeURIComponent(token)}`
}

function allSoldUrl(alert: SoldAlert): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  if (alert.kind === 'neighborhood') return `${site}/${alert.citySlug}/${alert.slug}`
  const q = alert.kind === 'zip' ? `zip=${alert.zip}` : `city=${encodeURIComponent(alert.city || '')}`
  return `${site}/search/gallery?${q}&listingStatus=sold&soldWithin=lastMonth`
}

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const day = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })

/** Pure: "N buyers ... searching in X" for the email, or '' (3+ only). Exported for tests. */
export function buyersLine(buyers: { count: number | null; where: string } | null, siteName: string): string {
  if (!buyers?.count || buyers.count < 3) return ''
  return `${buyers.count} buyers on ${siteName} are searching in ${buyers.where} right now.`
}

/** Site buyers searching the area (city or ZIP; a neighborhood counts its city). Never blocks a send. */
async function areaBuyers(alert: SoldAlert): Promise<{ count: number | null; where: string } | null> {
  const zip = alert.kind === 'zip' ? alert.zip : undefined
  const city = alert.kind === 'zip' ? undefined : alert.city
  if (!zip && !city) return null
  try {
    return { count: await countAreaBuyers({ zip, city }), where: (zip || city) as string }
  } catch {
    return null
  }
}

async function sendEmail(
  email: string,
  firstName: string | undefined,
  alert: SoldAlert,
  homes: SoldHome[],
  buyers: { count: number | null; where: string } | null = null,
): Promise<boolean> {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const stopUrl = soldAlertsStopUrl(email)
  const shown = homes.slice(0, MAX_HOMES)
  const cards = shown
    .map((h) =>
      homeCard({
        url: `${site}/listing/${encodeURIComponent(h.mlsNumber)}`,
        goldBadges: ['Sold'],
        kicker: `Closed ${day(h.closedAt)}`,
        headline: money(h.soldPrice),
        details: homeDetails(h) || undefined,
        addressLine: h.addressLine,
        cityLine: h.cityLine,
        buttonLabel: '',
      }),
    )
    .join('')
  const more = homes.length > shown.length ? paragraph(`Plus ${homes.length - shown.length} more.`) : ''
  const hi = firstName ? `Hi ${esc(firstName)},` : 'Hi,'
  const label = esc(alert.label)
  const agent = await agentForRecipient(email)
  const demand = buyersLine(buyers, backendTenant.brand.siteName)
  const html = brandEmail({
    agent,
    unsubscribeAll: unsubscribeAllUrl(email),
    headline: `Sold this week in ${alert.label}`,
    body:
      paragraph(`${hi} ${homes.length === 1 ? 'this home' : `these ${homes.length} homes`} closed in ${label}.`) +
      cards +
      more +
      button(`See all sold homes in ${alert.label}`, allSoldUrl(alert)) +
      (demand ? paragraph(esc(demand)) : '') +
      paragraph('Curious what yours would sell for today?') +
      button('What’s my home worth?', `${site}/home-value`, false),
    why: `You get this because you asked for an email when homes sell in ${alert.label} on ${backendTenant.brand.domainDisplay}.`,
    stop: { url: stopUrl, label: 'Stop sold-home emails' },
  })
  const text = [
    `${hi} these homes closed in ${alert.label}.`,
    ...shown.map(
      (h) =>
        `${money(h.soldPrice)}, closed ${day(h.closedAt)}: ${h.addressLine}, ${h.cityLine}${homeDetails(h) ? `\n${homeDetails(h)}` : ''}\n${site}/listing/${h.mlsNumber}`,
    ),
    `See all sold homes in ${alert.label}: ${allSoldUrl(alert)}`,
    ...(demand ? [demand] : []),
    `What's my home worth? ${site}/home-value`,
    `Stop sold-home emails: ${stopUrl}`,
  ].join('\n\n')
  const sent = await sendgridService.send({
    to: { email, name: firstName },
    fromName: agent.name,
    marketing: true,
    subject: soldSubject(alert.label, homes.length),
    html,
    text,
    customHeaders: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    customArgs: { alertType: SOLD_ALERTS_CAMPAIGN },
  })
  return !sent.skipped
}

/** `bestHour`: see processOpenHouseEmails (scheduled hourly run: each owner once that day, from their usual hour, 2 hours after any other email). */
export async function processSoldAlerts(opts: { dryRun?: boolean; now?: Date; bestHour?: { defaultHour: number } } = {}): Promise<{
  users: number
  areas: number
  emails: number
  homes: number
  skipped?: string
}> {
  const empty = { users: 0, areas: 0, emails: 0, homes: 0 }
  if (!(await emailEnabled('soldAlerts'))) return { ...empty, skipped: 'switch_off' }
  const now = opts.now ?? new Date()

  let users = await SiteUserModel.find({ 'soldAlerts.0': { $exists: true }, soldAlertsOff: { $ne: true } })
    .select('email name soldAlerts soldAlertsCheckedAt')
    .lean()
  if (opts.bestHour) {
    // Hourly run: owners whose usual hour has come, not handled yet today,
    // and not emailed by us in the last 2 hours (they wait for a later run).
    const today = startOfEasternDay(now)
    users = users.filter((u) => !(u.soldAlertsCheckedAt && u.soldAlertsCheckedAt >= today))
    users = await dueThisHour(users, opts.bestHour.defaultHour, now, true)
    users = await spacedOut(users, now, lastRunHour(opts.bestHour.defaultHour))
    if (!opts.dryRun && users.length) {
      await SiteUserModel.updateMany({ _id: { $in: users.map((u) => u._id) } }, { $set: { soldAlertsCheckedAt: now } })
    }
  }

  const sales = new Map<string, SoldHome[] | null>()
  for (const user of users) {
    for (const alert of (user.soldAlerts || []) as SoldAlert[]) {
      const key = areaKey(alert)
      if (sales.has(key)) continue
      try {
        sales.set(key, await fetchAreaSales(alert, now))
      } catch (err) {
        logger.warn({ err, data: { key } }, '[soldAlerts] area fetch failed')
        sales.set(key, null)
      }
    }
  }
  const result = { users: users.length, areas: sales.size, emails: 0, homes: 0 }
  const buyersByArea = new Map<string, Awaited<ReturnType<typeof areaBuyers>>>()

  for (const user of users) {
    for (const alert of (user.soldAlerts || []) as SoldAlert[]) {
      const key = alert.key || areaKey(alert)
      const homes = pickNewSales({ lastSentAt: alert.lastSentAt, sentMls: alert.sentMls || [] }, sales.get(key) || [], now)
      if (!homes.length) continue
      result.homes += homes.length
      if (opts.dryRun) continue
      try {
        if (!buyersByArea.has(key)) buyersByArea.set(key, await areaBuyers(alert))
        if (!(await sendEmail(user.email, user.name?.split(' ')[0], alert, homes, buyersByArea.get(key) ?? null))) continue
        result.emails++
        const shown = homes.slice(0, MAX_HOMES).map((h) => h.mlsNumber)
        await SiteUserModel.updateOne(
          { _id: user._id },
          { $set: { 'soldAlerts.$[a].lastSentAt': now, 'soldAlerts.$[a].sentMls': mergeSent(alert.sentMls || [], shown) } },
          { arrayFilters: [{ 'a.key': key }] },
        )
      } catch (err) {
        logger.error({ err, data: { userId: String(user._id), key } }, '[soldAlerts] user failed')
      }
    }
  }
  return result
}

/** Signs a buyer up for one area. Idempotent on the area. */
export async function addSoldAlert(userId: string, area: Omit<SoldAlert, 'key' | 'createdAt' | 'sentMls' | 'lastSentAt'>): Promise<SoldAlert[]> {
  const key = areaKey(area)
  await SiteUserModel.updateOne(
    { _id: userId, 'soldAlerts.key': { $ne: key } },
    { $push: { soldAlerts: { ...area, key, createdAt: new Date(), sentMls: [] } } },
  )
  // Signing up again turns the emails back on after a stop link.
  await SiteUserModel.updateOne({ _id: userId }, { $unset: { soldAlertsOff: 1 } })
  const user = await SiteUserModel.findById(userId).select('soldAlerts').lean()
  return (user?.soldAlerts || []) as SoldAlert[]
}

/** "Stop sold-home emails" from the email. */
export async function stopSoldAlerts(email: string): Promise<boolean> {
  const res = await SiteUserModel.updateOne({ email: email.toLowerCase() }, { $set: { soldAlertsOff: true } })
  return res.matchedCount > 0
}
