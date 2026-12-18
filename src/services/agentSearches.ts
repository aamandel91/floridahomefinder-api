/**
 * Agent controls for a lead's saved searches (SureSend widget).
 *
 * Agents build searches with Matrix-style MLS criteria (mlsCriteria.ts). They
 * are ordinary site_digest searches, so they email through FHF, show on the
 * lead's account page and pause the auto-search like a lead's own search.
 * Agents can also see the auto-search and why it was picked, edit it, make it
 * a regular saved search, or turn auto-searches off for the lead.
 */

import mongoose from 'mongoose'
import { SavedSearchModel, type IPolygonZone, type ISavedSearch } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { listingsService, logger, siteSavedSearchDigestService } from './instances.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import {
  describeMlsCriteria,
  mirrorSiteFilters,
  mlsCriteriaToParams,
  sanitizeMlsCriteria,
  type MlsCriteria,
} from './mlsCriteria.js'
import { autoSearchTag, describeAutoSearch, type AutoSearchFilters } from './autoSearchProfile.js'
import { applyTagsToPerson, findHouseholdContactsByEmail, findPersonIdByEmail, listUsers } from './suresend.js'
import { toE164 } from './sms.js'
import { findLeadSite, type LeadSite } from './leadSite.js'
import { RplSortBy } from '../types/repliers.js'
import { applyHouseholdChoices, cleanCcEmails, hasInvalidCc } from './alertCopies.js'
import { alertCopyRecipients } from './coBuyers.js'
import { ApiError } from '../lib/errors.js'
import { savedSearchAreas } from './savedSearchMap.js'
import type { RplListingsSearchDto } from '../validate/listings.js'

export const AGENT_FREQUENCIES = ['instant', 'daily', 'weekly', 'biweekly', 'monthly'] as const
export type AgentFrequency = (typeof AGENT_FREQUENCIES)[number]

/** Homes queued for the first email when the agent sends current matches. */
const SEND_NOW_LIMIT = 25

export type AgentSearchRow = {
  /** Same id shape the widget already uses for FHF searches. */
  searchId: string
  id: string
  name: string
  kind: 'auto' | 'agent' | 'lead'
  deliveryMode: string
  status: string
  pausedReason?: string
  frequency: string
  summary: string[]
  criteria: MlsCriteria | null
  filters: Record<string, unknown>
  /** A lead's own search: its drawn areas or saved map view, for the agent editor. */
  areas?: IPolygonZone[]
  reasons?: string[]
  basis?: string
  agentName?: string
  totalMatchCount?: number
  lastDigestAt?: Date
  createdAt?: Date
  /** Extra addresses that get a copy of each alert. */
  ccEmails: string[]
  /** Who gets the agent's copy, if anyone. */
  agentCopyEmail?: string
  /** The agent gets a text when this search emails the lead. */
  agentText?: boolean
  /** Copies stopped on this search (by the copied person or the agent). */
  copyStoppedEmails: string[]
  /** Which site's emails this search sends. */
  site: LeadSite
}

export type LeadAutoState = {
  exists: boolean
  /** Where the lead came from; new agent searches send this site's emails. */
  site?: LeadSite
  /** false = an agent or the lead turned the auto-search off. */
  autoOn: boolean
  /** The lead stopped one of their own searches, so the auto-search stays paused. */
  held: boolean
  /**
   * Spouse / partner (SureSend relationships) and site co-buyers. They get a
   * copy of every saved search unless it is unchecked on that search.
   */
  household?: Array<{ email: string; name?: string }>
}

function normEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function isObjectId(id: string): boolean {
  return mongoose.isValidObjectId(id) && /^[a-f0-9]{24}$/i.test(id)
}

function refreshAutoSearchSoon(userId: string): void {
  void import('./autoSearch.js')
    .then((m) => m.refreshAutoSearch(userId))
    .catch((err) => logger.warn({ err, data: { userId } }, '[AgentSearches] auto-search refresh failed'))
}

function toRow(doc: ISavedSearch): AgentSearchRow {
  const filters = (doc.filters || {}) as Record<string, unknown>
  const criteria = filters['mls'] && typeof filters['mls'] === 'object' ? (filters['mls'] as MlsCriteria) : null
  const kind: AgentSearchRow['kind'] = doc.autoManaged ? 'auto' : doc.createdBy === 'agent' ? 'agent' : 'lead'
  const areas = criteria ? undefined : savedSearchAreas(doc.polygons || [], doc.mapBounds)
  const summary = criteria
    ? describeMlsCriteria(criteria)
    : [
        describeAutoSearch(filters as AutoSearchFilters),
        ...(areas || []).map((a, i) =>
          a.type === 'exclude' ? (/^not /i.test(a.name || '') ? a.name : `not ${a.name || `area ${i + 1}`}`) : a.name || `map area ${i + 1}`,
        ),
      ].filter((x): x is string => Boolean(x))
  return {
    searchId: `site_${String(doc._id)}`,
    id: String(doc._id),
    name: doc.name,
    kind,
    deliveryMode: doc.deliveryMode,
    status: doc.deliveryStatus,
    pausedReason: doc.autoPausedReason || undefined,
    site: doc.site || 'floridahomefinder',
    frequency: doc.alertFrequency || 'daily',
    summary,
    criteria,
    filters,
    ...(areas?.length ? { areas } : {}),
    reasons: doc.autoReasons?.length ? doc.autoReasons : undefined,
    basis: doc.autoBasis || undefined,
    agentName: doc.agentName || undefined,
    totalMatchCount: doc.totalMatchCount,
    lastDigestAt: doc.lastDigestAt,
    createdAt: doc.createdAt,
    ccEmails: doc.ccEmails || [],
    agentCopyEmail: doc.agentCopyEmail || undefined,
    agentText: Boolean(doc.agentTextPhone),
    copyStoppedEmails: doc.copyStoppedEmails || [],
  }
}

/** Same people sendAlertCopies copies: site co-buyers plus SureSend relationships. */
async function leadHousehold(
  email: string,
  coBuyerIds: unknown[] | undefined,
): Promise<Array<{ email: string; name?: string }>> {
  const [coBuyers, fromCrm] = await Promise.all([
    coBuyerIds?.length
      ? SiteUserModel.find({ _id: { $in: coBuyerIds as mongoose.Types.ObjectId[] } }).select({ email: 1, name: 1 }).lean()
      : [],
    findHouseholdContactsByEmail(email).catch((err) => {
      logger.warn({ err }, '[AgentSearches] SureSend relationships failed')
      return []
    }),
  ])
  return alertCopyRecipients({ leadEmail: email, coBuyers: [...fromCrm, ...coBuyers] })
}

async function findLeadSearch(id: string, email: string): Promise<ISavedSearch | null> {
  if (!isObjectId(id) || !email) return null
  const user = await SiteUserModel.findOne({ email }).select('_id').lean()
  return SavedSearchModel.findOne({
    _id: id,
    deliveryMode: 'site_digest',
    $or: [{ email }, ...(user ? [{ userId: user._id }] : [])],
  })
}

export async function listLeadSearches(emailInput: string): Promise<{
  lead: LeadAutoState
  searches: AgentSearchRow[]
}> {
  const email = normEmail(emailInput)
  const [user, site] = await Promise.all([
    email ? SiteUserModel.findOne({ email }).lean() : null,
    email ? findLeadSite(email) : ('floridahomefinder' as const),
  ])
  if (!user) return { lead: { exists: false, autoOn: true, held: false, site }, searches: [] }
  const [docs, household] = await Promise.all([
    SavedSearchModel.find({
      deliveryMode: 'site_digest',
      $or: [{ userId: user._id }, { email }],
    })
      .sort({ autoManaged: -1, createdAt: -1 })
      .limit(50),
    leadHousehold(email, user.coBuyerIds),
  ])
  return {
    lead: {
      exists: true,
      site,
      autoOn: !user.autoSearchOptOut,
      held: Boolean(user.autoSearchHeld),
      household,
    },
    searches: docs.map(toRow),
  }
}

type Preview = {
  mlsNumber: string
  listPrice?: number
  address: string
  beds?: unknown
  baths?: unknown
  sqft?: unknown
  imageUrl?: string
}

/** Fields preview() reads. */
const PREVIEW_FIELDS = 'mlsNumber,listPrice,address,details,images'

function preview(raw: Record<string, unknown>): Preview | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const a = (raw['address'] || {}) as Record<string, unknown>
  const d = (raw['details'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .join(' ')
  const unit = a['unitNumber'] ? ` #${a['unitNumber']}` : ''
  const images = raw['images']
  const first = Array.isArray(images) && typeof images[0] === 'string' ? (images[0] as string) : undefined
  return {
    mlsNumber,
    listPrice: typeof raw['listPrice'] === 'number' ? (raw['listPrice'] as number) : undefined,
    address: `${street}${unit}${a['city'] ? `, ${a['city']}` : ''}`,
    beds: d['numBedrooms'],
    baths: d['numBathrooms'],
    sqft: d['sqft'],
    imageUrl: first ? (first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=small`) : undefined,
  }
}

/**
 * Live count for the criteria form, plus how many new listings a month it
 * would have sent, so the agent can judge alert volume before saving.
 */
export async function countCriteria(input: unknown): Promise<{
  count: number
  newLast30Days: number
  summary: string[]
  sample: Preview[]
}> {
  const criteria = sanitizeMlsCriteria(input)
  const params = { ...mlsCriteriaToParams(criteria), sortBy: RplSortBy.createdOnDesc }
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  const [all, recent] = await Promise.all([
    // The agent is watching this count: it may come from Elasticsearch.
    listingsService.search({
      ...params,
      pageNum: 1,
      resultsPerPage: 6,
      listings: true,
      fields: PREVIEW_FIELDS,
      fieldsOnly: true,
      allowEs: true,
    } as unknown as RplListingsSearchDto) as Promise<{ count?: number; listings?: Record<string, unknown>[] }>,
    listingsService.search({
      ...params,
      minListDate: since,
      pageNum: 1,
      resultsPerPage: 1,
      listings: false,
      fields: 'mlsNumber',
      fieldsOnly: true,
      allowEs: true,
    } as unknown as RplListingsSearchDto) as Promise<{ count?: number }>,
  ])
  return {
    count: all.count ?? 0,
    newLast30Days: recent.count ?? 0,
    summary: describeMlsCriteria(criteria),
    sample: (all.listings || []).map(preview).filter((p): p is Preview => Boolean(p)),
  }
}

export type AgentContext = {
  email: string
  fullName?: string
  phone?: string
  agentName?: string
  /** Signed-in agent's email (from the verified SureSend widget context). */
  agentEmail?: string
}

type CopyOptions = { cc?: unknown; agentCopy?: unknown; agentText?: unknown; household?: unknown }

/**
 * CC list and agent copy from the form. Throws 400 on a typo'd address so the
 * agent isn't left thinking someone is copied when they aren't.
 */
/** The signed-in agent's mobile from their SureSend profile (E.164), or throws 400. */
async function agentMobile(ctx: AgentContext): Promise<string> {
  const agentEmail = normEmail(ctx.agentEmail)
  if (!agentEmail) throw new ApiError('Could not tell which agent is signed in', { status: 400 })
  const users = await listUsers()
  const me = users.find((u) => normEmail(u.email) === agentEmail)
  const phone = toE164(me?.phone)
  if (!phone) {
    throw new ApiError(
      'Your SureSend profile has no mobile number. Add it in SureSend (Settings > Profile), then turn texts on.',
      { status: 400 },
    )
  }
  return phone
}

/** "Text me" on or off. The phone is looked up before anything is saved. */
function applyAgentText(doc: ISavedSearch, body: CopyOptions, textPhone: string | undefined): void {
  if (textPhone) doc.agentTextPhone = textPhone
  else if (body.agentText === false) doc.set('agentTextPhone', undefined)
}

function applyCopyOptions(doc: ISavedSearch, ctx: AgentContext, body: CopyOptions): void {
  if (body.cc !== undefined) {
    if (hasInvalidCc(body.cc)) {
      throw new ApiError('One of the CC addresses is not a valid email', { status: 400 })
    }
    const cc = cleanCcEmails(body.cc)
    doc.set('ccEmails', cc.length ? cc : undefined)
    // Re-adding someone who clicked "Stop these copies" turns their copies back on.
    if (cc.length && doc.copyStoppedEmails?.length) {
      doc.copyStoppedEmails = doc.copyStoppedEmails.filter((e) => !cc.includes(e))
    }
  }
  if (body.agentCopy === true) {
    const agentEmail = normEmail(ctx.agentEmail)
    if (!agentEmail) throw new ApiError('Could not tell which agent is signed in', { status: 400 })
    doc.agentCopyEmail = agentEmail
    if (doc.copyStoppedEmails?.includes(agentEmail)) {
      doc.copyStoppedEmails = doc.copyStoppedEmails.filter((e) => e !== agentEmail)
    }
  } else if (body.agentCopy === false) {
    doc.set('agentCopyEmail', undefined)
  }
  // Household checkboxes: { "spouse@x.com": false } stops that person's copies.
  if (body.household !== undefined) {
    const stopped = applyHouseholdChoices(doc.copyStoppedEmails, body.household)
    doc.set('copyStoppedEmails', stopped.length ? stopped : undefined)
  }
}

/** Move the newest current matches into the queue so the next email has them. */
function queueCurrentMatches(doc: ISavedSearch): void {
  if (!doc.sentMlsNumbers?.length) return
  const now = doc.sentMlsNumbers.slice(0, SEND_NOW_LIMIT)
  doc.pendingMlsNumbers = [...new Set([...(doc.pendingMlsNumbers || []), ...now])]
  doc.sentMlsNumbers = doc.sentMlsNumbers.slice(SEND_NOW_LIMIT)
}

/** Email the queued matches in the background, not at the next daily run. */
function sendSoon(searchId: string): void {
  void siteSavedSearchDigestService
    .sendNow(searchId)
    .catch((err) => logger.warn({ err, data: { searchId } }, '[AgentSearches] send-now failed'))
}

function cleanFrequency(value: unknown): AgentFrequency | undefined {
  return AGENT_FREQUENCIES.find((f) => f === value)
}

function cleanName(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : undefined
}

export async function createAgentSearch(
  ctx: AgentContext,
  body: {
    name?: unknown
    criteria?: unknown
    frequency?: unknown
    sendCurrentNow?: unknown
    notes?: unknown
  } & CopyOptions,
): Promise<AgentSearchRow> {
  const email = normEmail(ctx.email)
  if (!email) throw new Error('Lead has no email')
  // Validate CC before anything is saved.
  if (hasInvalidCc(body.cc)) {
    throw new ApiError('One of the CC addresses is not a valid email', { status: 400 })
  }
  const textPhone = body.agentText === true ? await agentMobile(ctx) : undefined
  const criteria = sanitizeMlsCriteria(body.criteria)
  const name = cleanName(body.name) || 'Saved search'
  const frequency = cleanFrequency(body.frequency) || 'daily'
  const filters = { ...mirrorSiteFilters(criteria), mls: criteria }

  const created = await siteSavedSearchDigestService.create({
    email,
    name,
    filters,
    fullName: ctx.fullName,
    phone: ctx.phone,
    // The agent picks "send current matches now" below.
    firstEmail: false,
  })
  const doc = await SavedSearchModel.findById(created.searchId)
  if (!doc) throw new Error('Saved search was not created')

  doc.createdBy = 'agent'
  if (ctx.agentName) doc.agentName = ctx.agentName
  if ((await findLeadSite(email)) === 'countryclub') doc.site = 'countryclub'
  doc.alertFrequency = frequency
  const notes = cleanName(body.notes)
  if (notes) doc.notes = notes
  applyAgentText(doc, body, textPhone)
  applyCopyOptions(doc, ctx, body)
  // Optionally email the newest current matches right away, instead of only
  // listings that come on the market from now on.
  const sendNow = body.sendCurrentNow === true && Boolean(doc.sentMlsNumbers?.length)
  if (sendNow) queueCurrentMatches(doc)
  await doc.save()
  if (sendNow) sendSoon(String(doc._id))

  const summary = describeMlsCriteria(criteria).join(' · ')
  await trackLeadActivitySafe({
    // Note only: the lead did not do anything, so no lead event.
    email,
    ruusterEvent: 'lead.saved_search_created',
    note: {
      subject: `Saved search set up by ${ctx.agentName || 'an agent'}: ${name}`,
      body: `${ctx.agentName || 'An agent'} set this lead up on a ${frequency} new-listing email: ${summary}.${
        notes ? `\n\nNote: ${notes}` : ''
      }`,
    },
    metadata: { searchId: String(doc._id), searchName: name, createdBy: 'agent' },
  })
  refreshAutoSearchSoon(String(doc.userId))
  return toRow(doc)
}

export async function updateAgentSearch(
  ctx: AgentContext,
  id: string,
  body: {
    name?: unknown
    criteria?: unknown
    frequency?: unknown
    status?: unknown
    sendCurrentNow?: unknown
  } & CopyOptions,
): Promise<AgentSearchRow | null> {
  const email = normEmail(ctx.email)
  const doc = await findLeadSearch(id, email)
  if (!doc) return null
  const agentName = ctx.agentName || 'An agent'
  const textPhone = body.agentText === true ? await agentMobile(ctx) : undefined

  // Pausing or resuming the auto-search is turning it off or on for this lead.
  if (doc.autoManaged && (body.status === 'paused' || body.status === 'active')) {
    await setLeadAutoSearch(ctx, body.status === 'active')
    return toRow((await SavedSearchModel.findById(doc._id)) || doc)
  }
  const previousFrequency = doc.alertFrequency || 'daily'

  const name = cleanName(body.name)
  const criteria = body.criteria !== undefined ? sanitizeMlsCriteria(body.criteria) : undefined
  // An agent editing the auto-search takes it over: FHF stops changing it.
  if (doc.autoManaged && (name || criteria)) {
    doc.autoManaged = false
    doc.createdBy = 'agent'
    doc.set('autoPausedReason', undefined)
    await doc.save()
  }

  await siteSavedSearchDigestService.update(
    id,
    String(doc.userId),
    {
      ...(name ? { name } : {}),
      ...(body.status === 'active' || body.status === 'paused' ? { deliveryStatus: body.status } : {}),
      ...(criteria ? { criteria: { filters: { ...mirrorSiteFilters(criteria), mls: criteria } } } : {}),
    },
    { agentName },
  )

  const fresh = await SavedSearchModel.findById(doc._id)
  if (!fresh) return null
  const frequency = cleanFrequency(body.frequency)
  // update() may reset the frequency to daily; keep the agent's choice.
  fresh.alertFrequency = frequency || previousFrequency
  if (ctx.agentName && (name || criteria || frequency)) fresh.agentName = ctx.agentName
  applyAgentText(fresh, body, textPhone)
  applyCopyOptions(fresh, ctx, body)
  const sendNow =
    body.sendCurrentNow === true &&
    fresh.deliveryStatus === 'active' &&
    Boolean(fresh.sentMlsNumbers?.length)
  if (sendNow) queueCurrentMatches(fresh)
  if (body.status === 'paused') {
    // Like a lead stopping their own search: keep the auto-search from
    // stepping in with emails the agent did not expect.
    await SiteUserModel.updateOne({ _id: fresh.userId }, { $set: { autoSearchHeld: true } })
  }
  await fresh.save()
  if (sendNow) sendSoon(String(fresh._id))
  refreshAutoSearchSoon(String(fresh.userId))
  return toRow(fresh)
}

/** One click: the auto-search becomes a regular saved search the agent owns. */
export async function convertAutoSearch(
  ctx: AgentContext,
  id: string,
  body: { name?: unknown },
): Promise<AgentSearchRow | null> {
  const doc = await findLeadSearch(id, normEmail(ctx.email))
  if (!doc || !doc.autoManaged) return null
  doc.autoManaged = false
  doc.createdBy = 'agent'
  if (ctx.agentName) doc.agentName = ctx.agentName
  doc.name = cleanName(body.name) || doc.name
  doc.deliveryStatus = 'active'
  doc.set('autoPausedReason', undefined)
  await doc.save()
  await trackLeadActivitySafe({
    email: normEmail(ctx.email),
    ruusterEvent: 'lead.saved_search_updated',
    note: {
      subject: `Auto-search kept as a saved search: ${doc.name}`,
      body: `${ctx.agentName || 'An agent'} turned the lead's auto-search into a regular saved search. FHF no longer changes it from browsing.`,
    },
    metadata: { searchId: String(doc._id), createdBy: 'agent' },
  })
  return toRow(doc)
}

export async function deleteAgentSearch(ctx: AgentContext, id: string): Promise<boolean> {
  const doc = await findLeadSearch(id, normEmail(ctx.email))
  if (!doc) return false
  if (doc.autoManaged) {
    await setLeadAutoSearch(ctx, false)
  }
  await SavedSearchModel.deleteOne({ _id: doc._id })
  // Agent deletes do not hold the auto-search: if this was the lead's last
  // saved search, the auto-search can resume (Phase 2).
  if (!doc.autoManaged) refreshAutoSearchSoon(String(doc.userId))
  return true
}

/** Turn the auto-search on or off for one lead. */
export async function setLeadAutoSearch(ctx: AgentContext, enabled: boolean): Promise<LeadAutoState> {
  const email = normEmail(ctx.email)
  const user = await SiteUserModel.findOne({ email })
  if (!user) return { exists: false, autoOn: enabled, held: false }
  const auto = await SavedSearchModel.findOne({ userId: user._id, autoManaged: true, deliveryMode: 'site_digest' })
  if (enabled) {
    user.autoSearchOptOut = false
    user.autoSearchHeld = false
    await user.save()
    if (auto && auto.autoPausedReason === 'agent_off') {
      auto.deliveryStatus = 'active'
      auto.set('autoPausedReason', undefined)
      await auto.save()
    }
    // Auto-searches need the SureSend tag, so turning it on adds the tag.
    try {
      const personId = await findPersonIdByEmail(email)
      if (personId) await applyTagsToPerson(personId, [autoSearchTag()])
    } catch (err) {
      logger.warn({ err, data: { userId: String(user._id) } }, '[AgentSearches] auto-search tag apply failed')
    }
    refreshAutoSearchSoon(String(user._id))
  } else {
    user.autoSearchOptOut = true
    await user.save()
    if (auto && auto.deliveryStatus === 'active') {
      auto.deliveryStatus = 'paused'
      auto.autoPausedReason = 'agent_off'
      await auto.save()
    }
  }
  await trackLeadActivitySafe({
    email,
    ruusterEvent: 'lead.saved_search_updated',
    note: {
      subject: `Auto-search turned ${enabled ? 'on' : 'off'}`,
      body: `${ctx.agentName || 'An agent'} turned ${enabled ? 'on' : 'off'} FHF's "Homes picked for you" auto-search for this lead.`,
    },
  })
  return { exists: true, autoOn: enabled, held: Boolean(user.autoSearchHeld) }
}
