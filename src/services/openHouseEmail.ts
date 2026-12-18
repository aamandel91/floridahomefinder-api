/**
 * Friday open house email (Andy 2026-12-14). Fridays 9 AM Eastern, one email
 * per buyer: their saved homes with an open house this weekend, then homes
 * matching their active saved searches (incl. "Homes picked for you"), no
 * home twice, at most 12. Nothing to show = no email.
 *
 * Skipped: paused/stopped searches, buyers who stopped these emails
 * (SiteUser.openHouseEmailsOff), SureSend stages that hold alerts (Under
 * Contract, Closed, Do Not Contact... see alertPacing.stageHold), and anyone
 * in SureSend's Do Not Contact pond ("DNC Pond"). Listing-agent info is not in the
 * email (Andy: the IDX listing page carries it).
 *
 * Sends only with OPEN_HOUSE_EMAILS_LIVE=1 (off until SendGrid verifies the
 * domain) and SureSend configured (the pond check). Otherwise it counts only.
 * Admin switch: openHouseEmails.
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import type { Types } from 'mongoose'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { dueThisHour, startOfEasternDay } from './alertTiming.js'
import { lastRunHour, spacedOut } from './recentEmails.js'
import { filtersToListingsSearchParams } from './crmSavedSearchBatch.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { emailEnabled } from './emailSwitches.js'
import { stageHold } from './alertPacing.js'
import config from '../config.js'
import { doNotContactPondIds, findPersonStageAndPondByEmail } from './suresend.js'
import { listingsService, logger, sendgridService } from './instances.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient } from './emailAgent.js'
import { buildOpenHouseEmail, type Home } from './openHouseEmailTemplate.js'
import {
  pickHomes,
  weekendOpenHouses,
  weekendWindow,
  type OpenHouseEntry,
} from './openHouseWeekend.js'

export const OPEN_HOUSES_CAMPAIGN = 'open-houses'
const PER_SEARCH = 50

export function openHouseEmailsLive(): boolean {
  return process.env['OPEN_HOUSE_EMAILS_LIVE'] === '1'
}

function toHome(raw: Record<string, unknown>, window: { from: string; to: string }, now: Date): Home | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const openHouses = weekendOpenHouses(raw['openHouse'] as Record<string, OpenHouseEntry> | undefined, window, now)
  if (!openHouses.length) return null
  const a = (raw['address'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'] || a['streetDirection'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .map(String)
  const unit = a['unitNumber'] || a['unitNum']
  if (unit) street.push(`#${unit}`)
  const d = (raw['details'] || {}) as Record<string, unknown>
  const plural = (n: unknown, one: string, many: string) => `${n} ${Number(n) === 1 ? one : many}`
  const sqft = Number(d['sqft'])
  const details = [
    d['numBedrooms'] ? plural(d['numBedrooms'], 'Bed', 'Beds') : '',
    d['numBathrooms'] ? plural(d['numBathrooms'], 'Bath', 'Baths') : '',
    sqft > 0 ? `${sqft.toLocaleString('en-US')} Sq Ft` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const first = Array.isArray(raw['images']) ? raw['images'][0] : undefined
  return {
    mlsNumber,
    price: Number(raw['listPrice']) || undefined,
    addressLine: street.join(' ') || `Listing ${mlsNumber}`,
    cityLine: [[a['city'], a['state']].filter(Boolean).map(String).join(', '), a['zip']].filter(Boolean).map(String).join(' '),
    details,
    imageUrl:
      typeof first === 'string' ? (first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=medium`) : undefined,
    openHouses,
  }
}

const soonest = (a: Home, b: Home) =>
  a.openHouses[0]!.date.localeCompare(b.openHouses[0]!.date) || (a.openHouses[0]!.start ?? 0) - (b.openHouses[0]!.start ?? 0)

async function searchOpenHouses(
  params: Partial<RplListingsSearchDto>,
  window: { from: string; to: string },
  now: Date,
): Promise<Home[]> {
  const result = (await listingsService.search({
    ...params,
    status: [RplStatus.A],
    minOpenHouseDate: window.from,
    maxOpenHouseDate: window.to,
    pageNum: 1,
    resultsPerPage: PER_SEARCH,
    listings: true,
  } as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
  return (result.listings || [])
    .map((raw) => toHome(raw, window, now))
    .filter((h): h is Home => h !== null)
    .sort(soonest)
}

export function openHousesStopUrl(email: string): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const token = signEngagementToken({ email, purpose: 'stop', campaign: OPEN_HOUSES_CAMPAIGN, ttlDays: 400 })
  return `${site}/backend/saved-search-alerts/stop/${encodeURIComponent(token)}`
}

export type OpenHouseRunResult = {
  window: { from: string; to: string }
  live: boolean
  buyers: number
  withHomes: number
  sent: number
  skipped: Record<string, number>
  reason?: string
}

/**
 * One run. dryRun (or not live) counts without sending. onlyEmail limits the
 * run to one buyer (a test send still needs live + SureSend unless dryRun).
 */
/**
 * `bestHour`: the scheduled hourly run sends to each buyer once that day,
 * from their usual hour on (defaultHour without enough history;
 * alertTiming.ts), at least 2 hours after any other email we sent them
 * (recentEmails.ts). A manual run sends to everyone.
 */
export async function processOpenHouseEmails(
  opts: { dryRun?: boolean; onlyEmail?: string; now?: Date; bestHour?: { defaultHour: number } } = {},
): Promise<OpenHouseRunResult> {
  const now = opts.now ?? new Date()
  const window = weekendWindow(now)
  const live = openHouseEmailsLive() && !opts.dryRun
  const result: OpenHouseRunResult = { window, live, buyers: 0, withHomes: 0, sent: 0, skipped: {} }
  const skip = (why: string) => (result.skipped[why] = (result.skipped[why] || 0) + 1)
  if (!(await emailEnabled('openHouseEmails'))) return { ...result, reason: 'switch_off' }
  if (live && !config.suresend.apiToken) return { ...result, live: false, reason: 'suresend_not_configured' }

  const userQuery: Record<string, unknown> = { openHouseEmailsOff: { $ne: true } }
  if (opts.onlyEmail) userQuery['email'] = opts.onlyEmail.trim().toLowerCase()
  let users = await SiteUserModel.find(userQuery).select('email name favorites openHouseEmailCheckedAt').lean()
  if (opts.bestHour) {
    // Hourly run: buyers whose usual hour has come, not handled yet today,
    // and not emailed by us in the last 2 hours (they wait for a later run).
    const today = startOfEasternDay(now)
    users = users.filter((u) => !(u.openHouseEmailCheckedAt && u.openHouseEmailCheckedAt >= today))
    users = await dueThisHour(users, opts.bestHour.defaultHour, now, true)
    users = await spacedOut(users, now, lastRunHour(opts.bestHour.defaultHour))
  }
  const out = await runOpenHouseEmails(users, opts, now, window, live, result, skip)
  // Handled for today (a run that stopped early, e.g. no DNC pond, retries next hour).
  if (opts.bestHour && !opts.dryRun && !out.reason && users.length) {
    await SiteUserModel.updateMany({ _id: { $in: users.map((u) => u._id) } }, { $set: { openHouseEmailCheckedAt: now } })
  }
  return out
}

async function runOpenHouseEmails(
  users: Array<{ _id: unknown; email: string; name?: string; favorites?: unknown[] }>,
  opts: { dryRun?: boolean },
  now: Date,
  window: ReturnType<typeof weekendWindow>,
  live: boolean,
  result: OpenHouseRunResult,
  skip: (why: string) => void,
): Promise<OpenHouseRunResult> {
  const searches = await SavedSearchModel.find(
    {
      userId: { $in: users.map((u) => u._id as Types.ObjectId) },
      deliveryMode: 'site_digest',
      deliveryStatus: 'active',
      pausedReason: { $in: [null, ''] },
    },
    { userId: 1, email: 1, filters: 1, polygons: 1, mapBounds: 1 },
  ).lean()
  const byUser = new Map<string, typeof searches>()
  for (const s of searches) {
    // A co-buyer copy is not this buyer's own search.
    const owner = users.find((u) => String(u._id) === String(s.userId))
    if (!owner || (s.email && s.email.toLowerCase() !== owner.email.toLowerCase())) continue
    byUser.set(String(s.userId), [...(byUser.get(String(s.userId)) || []), s])
  }

  // One Repliers call per distinct search, one batch for all saved homes.
  const searchCache = new Map<string, Promise<Home[]>>()
  const homesFor = (filters: Record<string, unknown>) => {
    const key = savedSearchCriteriaKey({ filters, polygons: [], mapBounds: undefined })
    if (!searchCache.has(key)) {
      searchCache.set(
        key,
        (async () => {
          const params = filtersToListingsSearchParams(filters)
          await applyClubCommunityScope(params as { neighborhood?: string[] })
          return searchOpenHouses(params, window, now)
        })().catch((err) => {
          logger.warn({ err }, '[openHouseEmail] search failed')
          return []
        }),
      )
    }
    return searchCache.get(key)!
  }
  const favMls = [...new Set(users.flatMap((u) => ((u.favorites || []) as Array<{ mlsNumber?: string }>).map((f) => f.mlsNumber).filter((m): m is string => !!m)))]
  const savedHomes = new Map<string, Home>()
  for (let i = 0; i < favMls.length; i += PER_SEARCH) {
    try {
      for (const h of await searchOpenHouses({ mlsNumber: favMls.slice(i, i + PER_SEARCH) } as Partial<RplListingsSearchDto>, window, now)) {
        savedHomes.set(h.mlsNumber, h)
      }
    } catch (err) {
      logger.warn({ err }, '[openHouseEmail] saved-home fetch failed')
    }
  }

  const pondIds = live ? await doNotContactPondIds() : new Set<string>()
  // No DNC pond found (renamed?) = we can't honor it, so send nothing.
  if (live && !pondIds.size) return { ...result, live: false, reason: 'dnc_pond_not_found' }
  for (const user of users) {
    const favs = ((user.favorites || []) as Array<{ mlsNumber?: string }>).map((f) => savedHomes.get(f.mlsNumber || '')).filter((h): h is Home => !!h)
    const mine = byUser.get(String(user._id)) || []
    if (!favs.length && !mine.length) continue
    result.buyers++
    const matched = (await Promise.all(mine.map((s) => homesFor((s.filters || {}) as Record<string, unknown>)))).flat().sort(soonest)
    const picked = pickHomes(favs.sort(soonest), matched)
    if (!picked.saved.length && !picked.matches.length) continue
    result.withHomes++
    if (!live) continue
    try {
      const crm = await findPersonStageAndPondByEmail(user.email)
      if (stageHold(crm.stage)) {
        skip('crm_stage')
        continue
      }
      if (crm.pondId && pondIds.has(crm.pondId)) {
        skip('do_not_contact_pond')
        continue
      }
      const stopUrl = openHousesStopUrl(user.email)
      const agent = await agentForRecipient(user.email)
      const email = buildOpenHouseEmail({ firstName: user.name?.split(' ')[0], stopUrl, ...picked, agent, unsubscribeAll: unsubscribeAllUrl(user.email) })
      const sent = await sendgridService.send({
        to: { email: user.email, name: user.name },
        fromName: agent.name,
        marketing: true,
        ...email,
        customHeaders: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        customArgs: { alertType: OPEN_HOUSES_CAMPAIGN },
      })
      if (sent.skipped) skip(sent.skipped === 'opted-out' ? 'opted_out' : 'sendgrid_disabled')
      else result.sent++
    } catch (err) {
      // A failed CRM check skips the buyer rather than risk emailing a do-not-contact lead.
      skip('error')
      logger.error({ err, data: { userId: String(user._id) } }, '[openHouseEmail] buyer failed')
    }
  }
  return result
}

/** "Stop open house emails" from the email. */
export async function stopOpenHouseEmails(email: string): Promise<boolean> {
  const res = await SiteUserModel.updateOne({ email: email.toLowerCase() }, { $set: { openHouseEmailsOff: true } })
  return res.matchedCount > 0
}

