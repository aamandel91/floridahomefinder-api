/**
 * Site saved-search daily digest.
 *
 * On create: silently baseline current matches into sentMlsNumbers (no email).
 * Daily cron: discover net-new MLS → pending queue → email up to BATCH_SIZE;
 * remainder carries to the next day. Empty pending → no email.
 */

import ExactSearchService, { type ExactSearchRequest } from './exactSearch.js'
import { siteFiltersToSearch } from './siteSearchFilters.js'
import type { Logger } from 'pino'
import type { Types } from 'mongoose'
import type { AppConfig } from '../config.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { tenant as countryclubTenant } from '../config/tenants/countryclub.js'
import {
  SavedSearchModel,
  type IPolygonZone,
  type ISavedSearch,
  type IMapBounds,
} from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import type ListingsService from './listings.js'
import type MagicLinkService from './magicLink.js'
import type SendGridService from './sendgrid.js'
import { CONDITION_FIELDS, conditionTagLabel } from './listingCondition.js'
import type { CrmListingPreview } from './crmSavedSearchEmail.js'
import {
  CRM_BATCH_SIZE,
  CRM_MAX_SNAPSHOT,
  filtersToListingsSearchParams,
} from './crmSavedSearchBatch.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { openPixelTag, redirectClickUrl, trackedListingUrl } from './emailEngagement.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import {
  buildSavedSearchUpdateActivity,
  diffCriteria,
} from './savedSearchUpdate.js'
import { RplStatus } from '../types/repliers.js'
import { alertPace, isEmailDue, latestDate, stageHold } from './alertPacing.js'
import { combinedSections, dueHourQuery, easternParts, startOfEasternDay, TIMING_RULES } from './alertTiming.js'
import { spacedOut } from './recentEmails.js'
import { describeCriteria } from './savedSearchSummary.js'
import { logAlertEmail } from './alertEmailLog.js'
import { buildAgentText, sendAgentText, sendSmsAlert } from './smsAlerts.js'
import { emailEnabled } from './emailSwitches.js'
import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { findHouseholdContactsByEmail, findPersonStageByEmail } from './suresend.js'
import { alertCopyRecipients, displayFirstName } from './coBuyers.js'
import { extraCopyRecipients, type CopyRole } from './alertCopies.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { siteAlertFrequency } from './siteAlertFrequency.js'
import { unsubscribeAllUrl } from './emailUnsubscribe.js'
import { agentForRecipient } from './emailAgent.js'
import { brandEmail, button, esc, GOLD, GOLD_TEXT, homeCard, paragraph, SANS } from './emailLayout.js'
import { savedSearchMap } from './savedSearchMap.js'
import { hiddenMlsForUser } from './hiddenHomes.js'

const MAGIC_TTL_DAYS = 30
/** Homes in the first email of a new saved search (newest first). Andy 2026-12-14. */
const FIRST_EMAIL_HOMES = 12

function isDuplicateKeyError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000,
  )
}

function formatPrice(n?: number): string | null {
  if (n == null || n <= 0) return null
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n)
}

function listingPreview(raw: Record<string, unknown>): CrmListingPreview | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const address = (raw['address'] || {}) as Record<string, unknown>
  const streetParts = [
    address['streetNumber'],
    address['streetDirectionPrefix'] || address['streetDirection'],
    address['streetName'],
    address['streetSuffix'],
  ]
    .filter(Boolean)
    .map(String)
  if (address['unitNumber'] || address['unitNum']) {
    streetParts.push(`#${address['unitNumber'] || address['unitNum']}`)
  }
  const details = (raw['details'] || {}) as Record<string, unknown>
  const images = raw['images']
  let imageUrl: string | undefined
  if (Array.isArray(images) && images.length) {
    const first = images[0]
    if (typeof first === 'string') {
      imageUrl = first.startsWith('http')
        ? first
        : `https://cdn.repliers.io/${first}?class=medium`
    }
  }
  return {
    mlsNumber,
    listPrice:
      typeof raw['listPrice'] === 'number' ? (raw['listPrice'] as number) : undefined,
    addressLine: streetParts.join(' ') || 'Address on file',
    cityLine: [address['city'], address['state'], address['zip']]
      .filter(Boolean)
      .map(String)
      .join(', '),
    beds: (details['numBedrooms'] as string | number) ?? undefined,
    baths: (details['numBathrooms'] as string | number) ?? undefined,
    sqft: (details['sqft'] as string | number) ?? undefined,
    imageUrl,
    urlPath: `/listing/${mlsNumber}`,
    condition: conditionTagLabel(raw),
  }
}

export type SiteDigestCreateInput = {
  /** Recipient email for digests (self or client). */
  email: string
  name: string
  /** daily (default) | weekly | monthly. */
  alertFrequency?: string
  filters: Record<string, unknown>
  polygons?: IPolygonZone[]
  mapBounds?: IMapBounds
  /** Send the newest current matches right away (default true). Agent searches decide this themselves. */
  firstEmail?: boolean
  /** Optional display name / phone when creating a SiteUser for a client. */
  fullName?: string
  phone?: string
  /**
   * When set, attach this SiteUser as owner. Otherwise find-or-create by email.
   * Agents saving for a client should omit this and pass the client's email.
   */
  userId?: string
}

export type SiteDigestApiShape = {
  searchId: string
  clientId: number
  name: string
  notificationFrequency: string
  deliveryMode: 'site_digest'
  deliveryStatus: string
  status: boolean
  /** FHF built this search from the lead's browsing and keeps it updated. */
  autoManaged?: boolean
  type: 'sale' | 'lease'
  class: string[]
  customFilters?: Record<string, unknown>
  cities?: string[]
  neighborhoods?: string | string[]
  minBeds?: number
  minBaths?: number
  minPrice?: number
  maxPrice?: number
  minGarageSpaces?: number
  minParkingSpaces?: number
  maxMaintenanceFee?: number
  map?: unknown
  excludePolygons?: [number, number][][]
  /** Full drawn-area list with names, so "View search" reopens the same areas. */
  polygons?: IPolygonZone[]
  pendingCount: number
  sentCount: number
  /** Why alerts are held (lead_stopped, or the CRM stage name). */
  pausedReason?: string
  /** Current send pace (daily, weekly, biweekly, monthly, quarterly). */
  sendTier?: string
  /** Homes in the most recent digest email. */
  newCount: number
  lastAlertedAt?: Date
  lastDigestAt?: Date
  lastDigestMlsNumbers: string[]
  pendingMlsNumbers: string[]
  totalMatchCount?: number
  createdAt?: Date
}

export type SiteDigestUpdatesShape = {
  searchId: string
  name: string
  pendingMlsNumbers: string[]
  lastDigestMlsNumbers: string[]
  /** Pending first, then last digest (deduped) — for PropertyCards. */
  updateMlsNumbers: string[]
  newCount: number
  pendingCount: number
  lastDigestAt?: Date
  lastAlertedAt?: Date
}

function isMongoObjectId(id: string): boolean {
  return /^[a-f0-9]{24}$/i.test(id)
}

export function isSiteDigestSearchId(id: string | number): boolean {
  return typeof id === 'string' && isMongoObjectId(id)
}

/** Email cards for alert listings. Country Club links go through this backend. */
function listingCards(
  listings: CrmListingPreview[],
  o: { first?: boolean; cc: boolean; baseUrl: string; siteUrl: string; engagement: { email: string; campaign: string } },
): string {
  return listings
    .map((l) => {
      const details = [
        l.beds != null ? `${l.beds} bd` : null,
        l.baths != null ? `${l.baths} ba` : null,
        l.sqft != null ? `${Number(l.sqft).toLocaleString('en-US')} sqft` : null,
      ]
        .filter(Boolean)
        .join(' · ')
      // FloridaCountryClubHomes can't read the click token, so its links
      // go through this backend, which records the click and redirects.
      const href = o.cc
        ? redirectClickUrl(o.baseUrl, { ...o.engagement, mlsNumber: l.mlsNumber }, `${o.siteUrl}${l.urlPath}?utm_medium=email`)
        : trackedListingUrl(`${o.baseUrl}${l.urlPath}`, {
            ...o.engagement,
            mlsNumber: l.mlsNumber,
          })
      return homeCard({
        url: href,
        imageUrl: l.imageUrl,
        badges: [...(o.first ? [] : ['New']), ...(l.condition ? [l.condition] : [])],
        headline: formatPrice(l.listPrice) || 'Price on request',
        details,
        addressLine: l.addressLine,
        cityLine: l.cityLine,
      })
    })
    .join('')
}

/** One search's email, worked out and ready to send (see prepareOne). */
type PreparedDigest = {
  doc: ISavedSearch
  email: string
  user: { name?: string; coBuyerIds?: unknown[]; lastActivityAt?: Date; lastReturnVisitAt?: Date } | null
  pace: { tier: string; intervalDays: number }
  batch: string[]
  pending: string[]
  listings: CrmListingPreview[]
}

export class SiteSavedSearchDigestService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private listings: ListingsService,
    private sendgrid: SendGridService,
    private magicLink: MagicLinkService,
    /** Runs saved searches with union filters, like the site does. */
    private exact?: ExactSearchService,
  ) {}

  async create(input: SiteDigestCreateInput): Promise<SiteDigestApiShape> {
    const email = input.email.trim().toLowerCase()
    if (!email) throw new Error('email is required')
    if (!input.name?.trim()) throw new Error('name is required')

    const user = input.userId
      ? await SiteUserModel.findById(input.userId)
      : await this.findOrCreateSiteUser({
          email,
          fullName: input.fullName,
          phone: input.phone,
        })
    if (!user) throw new Error('Site user not found')

    // Keep email on the user in sync when saving for an existing id.
    if (input.userId && user.email?.toLowerCase() !== email) {
      // Prefer the authenticated user's email for self-saves; do not overwrite
      // a different account. Require email match.
      if (user.email && user.email.toLowerCase() !== email) {
        throw new Error('Email does not match the signed-in user')
      }
    }

    // Idempotent create (S-43): same client + same criteria returns the
    // existing search, so a retry never creates a duplicate (or re-baselines).
    const criteriaKey = savedSearchCriteriaKey({
      filters: input.filters,
      polygons: input.polygons || [],
      mapBounds: input.mapBounds,
    })
    const existing = await this.findExistingDigest(user._id, email, criteriaKey)
    if (existing) {
      this.logger.info(
        { data: { searchId: String(existing._id), email } },
        '[SiteDigest] duplicate create — returning existing search',
      )
      return this.toApiShape(existing)
    }

    const { mlsNumbers, totalCount } = await this.snapshotMatches(
      input.filters,
      Infinity,
      savedSearchMap(input.polygons, input.mapBounds),
    )
    const firstEmail = input.firstEmail !== false

    let doc: ISavedSearch
    try {
      doc = await SavedSearchModel.create({
        userId: user._id,
        criteriaKey,
        name: input.name.trim(),
        filters: input.filters,
        polygons: input.polygons || [],
        mapBounds: input.mapBounds,
        alertFrequency: siteAlertFrequency(input.alertFrequency) || 'daily',
        source: 'site',
        deliveryMode: 'site_digest',
        deliveryStatus: 'active',
        email,
        // Intentionally not writing repliersClientId — digests do not use Repliers alerts.
        totalMatchCount: totalCount,
        // Andy 2026-12-14: no welcome email; the first email is the newest
        // current matches, sent right away. The rest is a silent baseline.
        pendingMlsNumbers: firstEmail ? mlsNumbers.slice(0, FIRST_EMAIL_HOMES) : [],
        sentMlsNumbers: firstEmail ? mlsNumbers.slice(FIRST_EMAIL_HOMES) : mlsNumbers,
        lastAlertedAt: new Date(),
        newCount: 0,
      })
    } catch (err) {
      // Concurrent retry raced past findOne — unique index wins; return the winner.
      if (isDuplicateKeyError(err)) {
        const raced = await this.findExistingDigest(user._id, email, criteriaKey)
        if (raced) {
          this.logger.info(
            { data: { searchId: String(raced._id), email } },
            '[SiteDigest] duplicate key on create — returning existing search',
          )
          return this.toApiShape(raced)
        }
      }
      throw err
    }

    this.logger.info(
      {
        data: {
          searchId: String(doc._id),
          email,
          baselineCount: mlsNumbers.length,
          totalMatchCount: totalCount,
        },
      },
      '[SiteDigest] created with silent baseline',
    )
    if (doc.pendingMlsNumbers?.length) {
      void this.sendNow(String(doc._id)).catch((err) =>
        this.logger.warn({ err, data: { searchId: String(doc._id) } }, '[SiteDigest] first email failed'),
      )
    }

    return this.toApiShape(doc)
  }

  private async findExistingDigest(
    userId: ISavedSearch['userId'],
    email: string,
    criteriaKey: string,
  ): Promise<ISavedSearch | null> {
    const byKey =
      (await SavedSearchModel.findOne({
        userId,
        source: 'site',
        deliveryMode: 'site_digest',
        criteriaKey,
      })) ||
      // Agent-for-client retries: also match on recipient email in case the
      // SiteUser row was re-resolved between attempts.
      (await SavedSearchModel.findOne({
        email,
        source: 'site',
        deliveryMode: 'site_digest',
        criteriaKey,
      }))
    if (byKey) return byKey

    // Legacy docs created before criteriaKey existed: compare by hash.
    const legacy = await SavedSearchModel.find({
      $or: [{ userId }, { email }],
      source: 'site',
      deliveryMode: 'site_digest',
      criteriaKey: { $exists: false },
    })
    return (
      legacy.find(
        (doc) =>
          savedSearchCriteriaKey({
            filters: doc.filters || {},
            polygons: doc.polygons || [],
            mapBounds: doc.mapBounds,
          }) === criteriaKey,
      ) || null
    )
  }

  private async findOrCreateSiteUser(input: {
    email: string
    fullName?: string
    phone?: string
  }) {
    const email = input.email.trim().toLowerCase()
    const existing = await SiteUserModel.findOne({ email })
    if (existing) {
      const updates: Record<string, unknown> = {}
      if (!existing.name && input.fullName) updates['name'] = input.fullName
      if (!existing.phone && input.phone) updates['phone'] = input.phone
      if (Object.keys(updates).length) {
        await SiteUserModel.updateOne({ _id: existing._id }, { $set: updates })
      }
      return existing
    }
    return SiteUserModel.create({
      email,
      name: input.fullName || undefined,
      phone: input.phone || undefined,
      favorites: [],
      searchHistory: [],
    })
  }

  async listForUser(userId: string): Promise<SiteDigestApiShape[]> {
    const docs = await SavedSearchModel.find({
      userId,
      source: 'site',
      deliveryMode: 'site_digest',
    })
      .sort({ createdAt: -1 })
      .limit(100)

    return docs.map((d) => this.toApiShape(d))
  }

  async update(
    searchId: string,
    userId: string,
    patch: {
      name?: string
      deliveryStatus?: 'active' | 'paused'
      alertFrequency?: string
      criteria?: {
        filters: Record<string, unknown>
        polygons?: IPolygonZone[]
        mapBounds?: IMapBounds
      }
    },
    /**
     * auto: FHF's auto-search refresh, not the lead; reasons go in the note.
     * agentName: an agent edited it in the SureSend widget, not the lead.
     */
    opts: { auto?: boolean; reasons?: string[]; agentName?: string } = {},
  ): Promise<SiteDigestApiShape | null> {
    if (!isMongoObjectId(searchId)) return null
    const doc = await SavedSearchModel.findOne({
      _id: searchId,
      userId,
      deliveryMode: 'site_digest',
      source: 'site',
    })
    if (!doc) return null
    // A lead who renames or edits their auto-search now owns it: FHF stops
    // updating it. Pausing alone does not count.
    const byLead = !opts.auto && !opts.agentName
    if (byLead && doc.autoManaged && (patch.name?.trim() || patch.criteria)) {
      doc.autoManaged = false
      await SiteUserModel.updateOne({ _id: userId }, { $set: { autoSearchOptOut: true } })
    }
    if (byLead && patch.deliveryStatus === 'paused') {
      // "Stop this alert" on the auto-search stops it for good; stopping one
      // of their own searches keeps the auto-search paused (SOW Phase 2).
      await SiteUserModel.updateOne(
        { _id: userId },
        { $set: doc.autoManaged ? { autoSearchOptOut: true } : { autoSearchHeld: true } },
      )
    }
    if (patch.name?.trim()) doc.name = patch.name.trim()
    const frequency = siteAlertFrequency(patch.alertFrequency)
    if (frequency) doc.alertFrequency = frequency
    if (patch.deliveryStatus) {
      doc.deliveryStatus = patch.deliveryStatus
      // Turning a search back on undoes "Stop this alert".
      if (patch.deliveryStatus === 'active' && doc.pausedReason === 'lead_stopped') {
        doc.pausedReason = undefined
      }
    }

    // Criteria edit (Ruuster parity: "saved search updated"). When the
    // normalized criteria actually change, apply them and silently
    // re-baseline — inventory under the NEW criteria is already known to the
    // lead, so it must not arrive as "new matches" tomorrow (mirrors create).
    if (patch.criteria) {
      const oldFilters = (doc.filters || {}) as Record<string, unknown>
      const newKey = savedSearchCriteriaKey({
        filters: patch.criteria.filters,
        polygons: patch.criteria.polygons || [],
        mapBounds: patch.criteria.mapBounds ?? doc.mapBounds,
      })
      const oldKey =
        doc.criteriaKey ||
        savedSearchCriteriaKey({
          filters: oldFilters,
          polygons: doc.polygons || [],
          mapBounds: doc.mapBounds,
        })

      if (newKey !== oldKey) {
        const changes = diffCriteria(oldFilters, patch.criteria.filters)
        const { mlsNumbers, totalCount } = await this.snapshotMatches(
          patch.criteria.filters,
          Infinity,
          savedSearchMap(
            patch.criteria.polygons || doc.polygons,
            patch.criteria.mapBounds ?? doc.mapBounds,
          ),
        )

        doc.filters = patch.criteria.filters
        if (patch.criteria.polygons) doc.polygons = patch.criteria.polygons
        if (patch.criteria.mapBounds) doc.mapBounds = patch.criteria.mapBounds
        doc.criteriaKey = newKey
        doc.totalMatchCount = totalCount
        doc.pendingMlsNumbers = []
        doc.sentMlsNumbers = mlsNumbers
        doc.lastAlertedAt = new Date()
        doc.newCount = 0
        // Editing criteria is engagement: back to the daily pace.
        doc.lastEngagedAt = new Date()
        await doc.save()

        if (doc.email) {
          const activity = buildSavedSearchUpdateActivity({
            email: doc.email,
            searchName: doc.name,
            searchId: String(doc._id),
            changes,
            totalMatchCount: totalCount,
          })
          if (opts.auto && activity.note) {
            activity.note.subject = `Auto-search updated: ${doc.name}`
            activity.note.body = activity.note.body.replace(
              'The lead changed the criteria of saved search',
              "FHF updated the lead's auto-search from their recent browsing,",
            )
            if (opts.reasons?.length) {
              activity.note.body += `\n\nWhy:\n${opts.reasons.map((r) => `• ${r}`).join('\n')}`
            }
          } else if (opts.agentName && activity.note) {
            activity.note.body = activity.note.body.replace(
              'The lead changed the criteria of saved search',
              `${opts.agentName} changed the criteria of saved search`,
            )
          }
          await trackLeadActivitySafe(activity)
        }
        this.logger.info(
          {
            data: {
              searchId: String(doc._id),
              changes: changes.length,
              baselineCount: mlsNumbers.length,
            },
          },
          '[SiteDigest] criteria updated — silent re-baseline + activity',
        )
        return this.toApiShape(doc)
      }
    }

    await doc.save()
    return this.toApiShape(doc)
  }

  async delete(searchId: string, userId: string): Promise<boolean> {
    if (!isMongoObjectId(searchId)) return false
    const deleted = await SavedSearchModel.findOneAndDelete({
      _id: searchId,
      userId,
      deliveryMode: 'site_digest',
      source: 'site',
    })
    // Deleting the auto-search means "stop": never build another one.
    // Deleting their own search keeps the auto-search paused (SOW Phase 2).
    if (deleted) {
      await SiteUserModel.updateOne(
        { _id: userId },
        { $set: deleted.autoManaged ? { autoSearchOptOut: true } : { autoSearchHeld: true } },
      )
    }
    return Boolean(deleted)
  }

  async getOne(searchId: string, userId: string): Promise<SiteDigestApiShape | null> {
    if (!isMongoObjectId(searchId)) return null
    const doc = await SavedSearchModel.findOne({
      _id: searchId,
      userId,
      deliveryMode: 'site_digest',
      source: 'site',
    })
    return doc ? this.toApiShape(doc) : null
  }

  /** In-app Updates: pending queue + most recent emailed digest MLS numbers. */
  async getUpdates(
    searchId: string,
    userId: string,
  ): Promise<SiteDigestUpdatesShape | null> {
    if (!isMongoObjectId(searchId)) return null
    const doc = await SavedSearchModel.findOne({
      _id: searchId,
      userId,
      deliveryMode: 'site_digest',
      source: 'site',
    }).lean()
    if (!doc) return null

    const pendingMlsNumbers = [...(doc.pendingMlsNumbers || [])]
    let lastDigestMlsNumbers = [...(doc.lastDigestMlsNumbers || [])]
    // Backfill for digests emailed before lastDigestMlsNumbers existed.
    if (!lastDigestMlsNumbers.length && (doc.newCount || 0) > 0) {
      const sent = doc.sentMlsNumbers || []
      lastDigestMlsNumbers = sent.slice(-Math.min(doc.newCount || 0, sent.length))
    }
    const seen = new Set<string>()
    const updateMlsNumbers: string[] = []
    for (const mls of [...pendingMlsNumbers, ...lastDigestMlsNumbers]) {
      if (!mls || seen.has(mls)) continue
      seen.add(mls)
      updateMlsNumbers.push(mls)
    }

    return {
      searchId: String(doc._id),
      name: doc.name,
      pendingMlsNumbers,
      lastDigestMlsNumbers,
      updateMlsNumbers,
      newCount: doc.newCount || lastDigestMlsNumbers.length,
      pendingCount: pendingMlsNumbers.length,
      lastDigestAt: doc.lastDigestAt,
      lastAlertedAt: doc.lastAlertedAt,
    }
  }

  /** Daily: discover new matches, enqueue, send up to BATCH_SIZE (or skip if empty). */
  async processDueDigests(limit = 25): Promise<{
    processed: number
    emailed: number
    skippedEmpty: number
    errors: number
  }> {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    const due = await SavedSearchModel.find({
      deliveryMode: 'site_digest',
      deliveryStatus: 'active',
      source: 'site',
      alertFrequency: { $ne: 'instant' },
      $or: [
        { lastAlertedAt: { $exists: false } },
        { lastAlertedAt: { $lt: startOfToday } },
      ],
    })
      .sort({ lastAlertedAt: 1 })
      .limit(limit)

    return this.processDocs(due)
  }

  /**
   * The scheduled run, every hour from 6:30 AM to 9:30 PM Eastern: each
   * search once a day, in the hour its lead is usually active (sendHour, see
   * alertTiming.ts), or at 6:30 AM when that isn't known yet. Every due
   * search is handled `batchSize` at a time, so the run doesn't stop at the
   * first batch. A search that errors is not retried in the same run.
   */
  async processAllDueDigests(batchSize = 100, now = new Date()): Promise<{
    processed: number
    emailed: number
    skippedEmpty: number
    errors: number
  }> {
    const startOfToday = startOfEasternDay(now)
    return this.processAllInBatches(
      {
        deliveryMode: 'site_digest',
        deliveryStatus: 'active',
        source: 'site',
        alertFrequency: { $ne: 'instant' },
        $and: [
          {
            $or: [
              { lastAlertedAt: { $exists: false } },
              { lastAlertedAt: { $lt: startOfToday } },
            ],
          },
          dueHourQuery(easternParts(now).hour),
        ],
      },
      batchSize,
      // A lead we emailed in the last 2 hours (open house, sold homes, home
      // value...) gets this alert in a later run today (recentEmails.ts).
      { spacedAt: now },
    )
  }

  private async processAllInBatches(
    query: Record<string, unknown>,
    batchSize: number,
    opts: { snapshotPages?: number; spacedAt?: Date } = {},
  ): Promise<{ processed: number; emailed: number; skippedEmpty: number; errors: number }> {
    const total = { processed: 0, emailed: 0, skippedEmpty: 0, errors: 0 }
    const seen: Types.ObjectId[] = []
    for (;;) {
      const due = await SavedSearchModel.find({ ...query, _id: { $nin: seen } })
        .sort({ lastAlertedAt: 1 })
        .limit(batchSize)
      if (!due.length) break
      seen.push(...due.map((d) => d._id))
      const send = opts.spacedAt ? await spacedOut(due, opts.spacedAt, TIMING_RULES.latestHour) : due
      const r = await this.processDocs(send, opts)
      total.processed += r.processed
      total.emailed += r.emailed
      total.skippedEmpty += r.skippedEmpty
      total.errors += r.errors
      if (due.length < batchSize) break
    }
    return total
  }

  /**
   * Instant searches (every 10 minutes): only the newest page of matches is
   * checked, since anything listed since the last run is on it. Daily
   * searches of a lead who is browsing hard right now (hotUntil, see
   * alertTiming.ts) run here too, so they hear about new matches within
   * minutes. Slower chosen frequencies are never sped up.
   */
  async processInstantDigests(batchSize = 100, now = new Date()): Promise<{
    processed: number
    emailed: number
    skippedEmpty: number
    errors: number
  }> {
    return this.processAllInBatches(
      {
        deliveryMode: 'site_digest',
        deliveryStatus: 'active',
        source: 'site',
        $or: [
          { alertFrequency: 'instant' },
          {
            hotUntil: { $gt: now },
            alertFrequency: { $in: ['daily', null] },
          },
        ],
      },
      batchSize,
      { snapshotPages: 1 },
    )
  }

  private async processDocs(
    due: ISavedSearch[],
    opts: { snapshotPages?: number } = {},
  ): Promise<{ processed: number; emailed: number; skippedEmpty: number; errors: number }> {
    let emailed = 0
    let skippedEmpty = 0
    let errors = 0
    // One SureSend stage lookup per recipient per run.
    const stages = new Map<string, Promise<string | undefined>>()
    const stageFor = (email: string) => {
      let p = stages.get(email)
      if (!p) {
        p = findPersonStageByEmail(email).catch((err) => {
          this.logger.warn({ err, data: { email } }, '[SiteDigest] stage lookup failed')
          return undefined
        })
        stages.set(email, p)
      }
      return p
    }

    // A lead with several searches due in this run gets ONE email with a
    // section per search, and a home in two of them shows once.
    const groups = new Map<string, ISavedSearch[]>()
    for (const doc of due) {
      const key = `${(doc.email || '').toLowerCase() || String(doc._id)}|${doc.site || ''}`
      groups.set(key, [...(groups.get(key) || []), doc])
    }
    for (const docs of groups.values()) {
      const prepared: PreparedDigest[] = []
      for (const doc of docs) {
        try {
          const p = await this.prepareOne(doc, stageFor, opts)
          if (p) prepared.push(p)
          else skippedEmpty += 1
        } catch (err) {
          errors += 1
          this.logger.error(
            { err, data: { searchId: String(doc._id) } },
            '[SiteDigest] process failed',
          )
        }
      }
      if (!prepared.length) continue
      try {
        if (prepared.length === 1) await this.sendSingle(prepared[0])
        else await this.sendCombinedEmail(prepared)
      } catch (err) {
        errors += prepared.length
        this.logger.error(
          { err, data: { searchIds: prepared.map((p) => String(p.doc._id)) } },
          '[SiteDigest] send failed',
        )
        continue
      }
      for (const p of prepared) {
        try {
          await this.finishOne(p)
          emailed += 1
        } catch (err) {
          errors += 1
          this.logger.error(
            { err, data: { searchId: String(p.doc._id) } },
            '[SiteDigest] finish failed',
          )
        }
      }
    }

    return {
      processed: due.length,
      emailed,
      skippedEmpty,
      errors,
    }
  }

  /**
   * Email a search's queued matches now instead of waiting for the daily run
   * (agent ticked "Email current matches now"). Stage holds and the admin
   * email switch still apply; the pace does not.
   */
  async sendNow(searchId: string): Promise<{ sent: boolean }> {
    if (!isMongoObjectId(searchId)) return { sent: false }
    const doc = await SavedSearchModel.findOne({
      _id: searchId,
      deliveryMode: 'site_digest',
      deliveryStatus: 'active',
    })
    if (!doc) return { sent: false }
    return this.processOne(doc, (email) => findPersonStageByEmail(email), { force: true })
  }

  private async processOne(
    doc: ISavedSearch,
    stageFor: (email: string) => Promise<string | undefined> = async () => undefined,
    opts: { force?: boolean; snapshotPages?: number } = {},
  ): Promise<{ sent: boolean }> {
    const p = await this.prepareOne(doc, stageFor, opts)
    if (!p) return null
    await this.sendSingle(p)
    await this.finishOne(p)
    return { sent: true }
  }

  /**
   * Everything before the email: holds, pacing, the batch and its previews.
   * Null when no email goes out for this search (the doc is saved).
   */
  private async prepareOne(
    doc: ISavedSearch,
    stageFor: (email: string) => Promise<string | undefined> = async () => undefined,
    opts: { force?: boolean; snapshotPages?: number } = {},
  ): Promise<PreparedDigest | null> {
    await this.discoverAndEnqueue(doc, opts.snapshotPages)
    const now = new Date()
    const email = (doc.email || '').toLowerCase()

    // CRM stage hold: Under Contract / Pending pause, closed or do-not-contact
    // stages hold too. New matches are absorbed silently, so when the stage
    // moves back (deal fell through) alerts restart fresh, not with a backlog.
    const hold = email ? stageHold(await stageFor(email)) : null
    if (hold) {
      doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...(doc.pendingMlsNumbers || [])]
      doc.pendingMlsNumbers = []
      doc.pausedReason = hold.reason
      doc.lastAlertedAt = now
      doc.newCount = 0
      await doc.save()
      return null
    }
    // Admin email switch off: absorb new matches like a hold, so turning it
    // back on doesn't send a backlog.
    if (!(await emailEnabled(doc.autoManaged ? 'autoSearchAlerts' : 'savedSearchAlerts'))) {
      doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...(doc.pendingMlsNumbers || [])]
      doc.pendingMlsNumbers = []
      doc.lastAlertedAt = now
      doc.newCount = 0
      await doc.save()
      return null
    }
    if (doc.pausedReason) doc.pausedReason = undefined

    // Slow down instead of stopping: pace by time since the lead engaged.
    const user = await SiteUserModel.findById(doc.userId)
      .select({ lastActivityAt: 1, lastReturnVisitAt: 1, name: 1, coBuyerIds: 1 })
      .lean()
    const engagedAt = latestDate(
      doc.lastEngagedAt,
      user?.lastActivityAt,
      user?.lastReturnVisitAt,
      doc.createdAt,
    )
    const pace = alertPace(doc.alertFrequency, engagedAt, now)
    doc.sendTier = pace.tier

    const pending = [...(doc.pendingMlsNumbers || [])]
    if (!pending.length || (!opts.force && !isEmailDue(doc.lastDigestAt, pace.intervalDays, now))) {
      // Not due yet: matches keep queueing for the next (slower) email.
      doc.lastAlertedAt = now
      if (!pending.length) doc.newCount = 0
      await doc.save()
      return null
    }

    // Slowed-down emails are a digest of the newest matches since the last
    // send, so each one is worth opening.
    const slowed = pace.intervalDays > 1 && !opts.force
    const batch = slowed
      ? pending.splice(Math.max(0, pending.length - CRM_BATCH_SIZE))
      : pending.splice(0, CRM_BATCH_SIZE)
    if (slowed) {
      // Older queued matches are not emailed later; mark them seen.
      doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...pending]
      pending.length = 0
    }
    const listings = await this.fetchPreviews(batch)
    if (!email) throw new Error('Saved search missing email')

    return { doc, email, user, pace, batch, pending, listings }
  }

  /** The lead's own email for one search. */
  private async sendSingle(p: PreparedDigest): Promise<void> {
    const { doc, email, pace, pending, listings } = p
    await this.sendDigestEmail({
      email,
      userId: String(doc.userId),
      searchId: String(doc._id),
      searchName: doc.name,
      criteria: describeCriteria(doc.filters || {}, doc.polygons || []),
      tier: pace.tier,
      listings,
      remainingCount: pending.length,
      picked: doc.autoManaged === true,
      first: !doc.lastDigestAt,
      site: doc.site,
    })
  }

  /** After the lead's email: texts, copies, and the search's send state. */
  private async finishOne(p: PreparedDigest): Promise<void> {
    const { doc, email, user, pace, batch, pending, listings } = p
    if (!doc.autoManaged) {
      void sendSmsAlert({
        userId: String(doc.userId),
        searchId: String(doc._id),
        searchName: doc.name,
        count: listings.length,
      }).catch((err) => this.logger.warn({ err }, '[SiteDigest] text alert failed'))
    }
    if (doc.agentTextPhone && listings.length) {
      const first = listings[0]
      const base = backendTenant.brand.siteUrl.replace(/\/$/, '')
      void sendAgentText(
        doc.agentTextPhone,
        buildAgentText({
          count: listings.length,
          leadName: user?.name || email,
          searchName: doc.name,
          firstAddress: first ? [first.addressLine, first.cityLine].filter(Boolean).join(', ') : undefined,
          firstUrl: first?.urlPath ? `${base}${first.urlPath.startsWith('/') ? '' : '/'}${first.urlPath}` : undefined,
        }),
      )
        .then((r) => {
          if (!r.sent) this.logger.warn({ data: { searchId: String(doc._id), reason: r.reason } }, '[SiteDigest] agent text not sent')
        })
        .catch((err) => this.logger.warn({ err }, '[SiteDigest] agent text failed'))
    }
    await this.sendAlertCopies(doc, email, user, {
      criteria: describeCriteria(doc.filters || {}, doc.polygons || []),
      tier: pace.tier,
      listings,
    })

    doc.pendingMlsNumbers = pending
    doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...batch]
    doc.lastDigestMlsNumbers = batch
    doc.lastDigestAt = new Date()
    doc.lastAlertedAt = doc.lastDigestAt
    doc.newCount = batch.length
    // Digests stay active — empty pending just means nothing new today.
    await doc.save()
  }

  /**
   * Co-buyers linked on the site, and the lead's spouse / partner in
   * SureSend, get a copy of the lead's alert, each with their own "Stop these
   * copies" link. Not for the auto-search, which follows the lead's own
   * browsing. A failed copy never fails the lead's.
   */
  private async sendAlertCopies(
    doc: ISavedSearch,
    leadEmail: string,
    user: { name?: string; coBuyerIds?: unknown[] } | null,
    content: { criteria: string; tier: string; listings: CrmListingPreview[] },
  ): Promise<void> {
    if (doc.autoManaged) return
    let household: Array<{ email: string; role: CopyRole }> = []
    if (await emailEnabled('coBuyerAlertCopies')) {
      const coBuyers = user?.coBuyerIds?.length
        ? await SiteUserModel.find({ _id: { $in: user.coBuyerIds as Types.ObjectId[] } })
            .select({ email: 1, name: 1 })
            .lean()
        : []
      const fromCrm = await findHouseholdContactsByEmail(leadEmail).catch((err) => {
        this.logger.warn({ err, data: { searchId: String(doc._id) } }, '[SiteDigest] SureSend relationships failed')
        return []
      })
      household = alertCopyRecipients({
        leadEmail,
        coBuyers: [...coBuyers, ...fromCrm],
        stoppedEmails: doc.copyStoppedEmails,
      }).map((r) => ({ email: r.email, role: 'household' as const }))
    }
    // Agent-set CC addresses and the agent's own copy (Ruuster parity).
    const extra = extraCopyRecipients({
      leadEmail,
      ccEmails: doc.ccEmails,
      agentCopyEmail: doc.agentCopyEmail,
      stoppedEmails: doc.copyStoppedEmails,
      alreadyCopied: household.map((r) => r.email),
    })
    for (const r of [...household, ...extra]) {
      try {
        await this.sendDigestEmail({
          email: r.email,
          userId: String(doc.userId),
          searchId: String(doc._id),
          searchName: doc.name,
          criteria: content.criteria,
          tier: content.tier,
          listings: content.listings,
          remainingCount: 0,
          copyFrom: displayFirstName(user?.name),
          copyRole: r.role,
          site: doc.site,
        })
      } catch (err) {
        this.logger.warn({ err, data: { searchId: String(doc._id), role: r.role } }, '[SiteDigest] alert copy failed')
      }
    }
  }

  private async discoverAndEnqueue(doc: ISavedSearch, maxPages?: number): Promise<number> {
    const { mlsNumbers, totalCount } = await this.snapshotMatches(
      doc.filters || {},
      maxPages,
      savedSearchMap(doc.polygons, doc.mapBounds),
    )
    doc.totalMatchCount = totalCount

    const known = new Set([
      ...(doc.sentMlsNumbers || []),
      ...(doc.pendingMlsNumbers || []),
    ])
    // "Not for me" homes are never emailed (hiddenHomes.ts).
    const hidden = doc.userId ? await hiddenMlsForUser(doc.userId) : new Set<string>()
    if (hidden.size && doc.pendingMlsNumbers?.some((m) => hidden.has(m))) {
      doc.pendingMlsNumbers = doc.pendingMlsNumbers.filter((m) => !hidden.has(m))
    }
    const fresh = mlsNumbers.filter((mls) => !known.has(mls) && !hidden.has(mls))
    if (fresh.length) {
      doc.pendingMlsNumbers = [...(doc.pendingMlsNumbers || []), ...fresh]
    }
    return fresh.length
  }

  /** New listings matching these filters in the last `days` days (auto-search volume check). */
  async countNewMatches(filters: Record<string, unknown>, days = 30): Promise<number> {
    const base = filtersToListingsSearchParams(filters)
    await applyClubCommunityScope(base as { neighborhood?: string[] })
    const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
    const result = (await this.listings.search({
      ...base,
      minListDate: since,
      pageNum: 1,
      resultsPerPage: 1,
      listings: false,
    } as RplListingsSearchDto)) as { count?: number }
    return result.count ?? 0
  }

  /**
   * `map` is the saved search's area (see savedSearchMap): undefined for no
   * area, null when exclusions cover the whole area (nothing can match).
   */
  private async snapshotMatches(
    filters: Record<string, unknown>,
    maxPages = Infinity,
    map?: string | null,
  ): Promise<{
    mlsNumbers: string[]
    totalCount: number
  }> {
    // Agent MLS criteria carry their own map areas and define the whole
    // search; an area left on the doc from before an agent edit must not override it.
    const agentCriteria = Boolean(filters['mls'] && typeof filters['mls'] === 'object')
    if (map === null && !agentCriteria) return { mlsNumbers: [], totalCount: 0 }
    const base = filtersToListingsSearchParams(filters)
    if (map && !agentCriteria) base.map = map
    await applyClubCommunityScope(base as { neighborhood?: string[] })

    const mlsNumbers: string[] = []
    let pageNum = 1
    let totalCount = 0
    const pageSize = 100
    // Boat dock, keyword groups, school rating and similar union filters run
    // through the same exact search the site uses (web Search.request).
    const union = agentCriteria ? undefined : siteFiltersToSearch(filters).exact
    const { sortBy, ...unionFilters } = base as Record<string, unknown>

    while (mlsNumbers.length < CRM_MAX_SNAPSHOT) {
      const params = {
        ...base,
        pageNum,
        resultsPerPage: pageSize,
        listings: true,
      } as RplListingsSearchDto

      const result = (
        union && this.exact
          ? await this.exact.search({
              ...union,
              filters: unionFilters as ExactSearchRequest['filters'],
              page: pageNum,
              pageSize,
              listings: true,
              sortBy: String(sortBy || 'createdOnDesc'),
            })
          : await this.listings.search(params)
      ) as {
        count?: number
        numPages?: number
        listings?: Record<string, unknown>[]
      }

      if (pageNum === 1) totalCount = result.count ?? 0
      const listings = result.listings || []
      if (!listings.length) break

      for (const raw of listings) {
        const mls = String(raw['mlsNumber'] || '')
        if (!mls || mlsNumbers.includes(mls)) continue
        mlsNumbers.push(mls)
        if (mlsNumbers.length >= CRM_MAX_SNAPSHOT) break
      }

      const numPages = result.numPages ?? pageNum
      if (pageNum >= numPages || pageNum >= maxPages) break
      pageNum += 1
    }

    return { mlsNumbers, totalCount }
  }

  private async fetchPreviews(mlsNumbers: string[]): Promise<CrmListingPreview[]> {
    if (!mlsNumbers.length) return []
    const out: CrmListingPreview[] = []
    const chunkSize = 50
    for (let i = 0; i < mlsNumbers.length; i += chunkSize) {
      const chunk = mlsNumbers.slice(i, i + chunkSize)
      try {
        const result = (await this.listings.search({
          mlsNumber: chunk,
          status: [RplStatus.A, RplStatus.U],
          resultsPerPage: chunk.length,
          listings: true,
          fields: CONDITION_FIELDS,
        } as RplListingsSearchDto)) as {
          listings?: Record<string, unknown>[]
        }
        const byMls = new Map<string, CrmListingPreview>()
        for (const raw of result.listings || []) {
          const preview = listingPreview(raw)
          if (preview) byMls.set(preview.mlsNumber, preview)
        }
        for (const mls of chunk) {
          const p = byMls.get(mls)
          if (p) out.push(p)
          else
            out.push({
              mlsNumber: mls,
              addressLine: `Listing ${mls}`,
              cityLine: '',
              urlPath: `/listing/${mls}`,
            })
        }
      } catch (err) {
        this.logger.warn(
          { err, data: { chunk } },
          '[SiteDigest] preview fetch failed',
        )
        for (const mls of chunk) {
          out.push({
            mlsNumber: mls,
            addressLine: `Listing ${mls}`,
            cityLine: '',
            urlPath: `/listing/${mls}`,
          })
        }
      }
    }
    return out
  }

  /**
   * One email for a lead with several searches due in the same run: a section
   * per search (its criteria, homes and own Change / Stop links), a home shown
   * once. The lead's own searches come first, "Homes picked for you" last.
   * Each search gets its own send-log row so opens and clicks stay per search.
   */
  private async sendCombinedEmail(prepared: PreparedDigest[]): Promise<void> {
    const ordered = [...prepared].sort((a, b) => Number(a.doc.autoManaged === true) - Number(b.doc.autoManaged === true))
    const sections = combinedSections(ordered)
    if (!sections.length) return
    if (sections.length === 1) {
      await this.sendSingle({ ...sections[0], listings: sections[0].shown })
      return
    }
    const first = sections[0]
    const email = first.email
    const userId = String(first.doc.userId)
    const baseUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    const cc = first.doc.site === 'countryclub'
    const brand = cc
      ? { siteUrl: countryclubTenant.brand.siteUrl.replace(/\/$/, ''), domainDisplay: countryclubTenant.brand.domainDisplay }
      : { siteUrl: baseUrl, domainDisplay: backendTenant.brand.domainDisplay }
    const total = sections.reduce((n, sec) => n + sec.shown.length, 0)

    const parts: string[] = []
    const textParts: string[] = []
    for (const sec of sections) {
      const searchId = String(sec.doc._id)
      const engagement = { email, campaign: `digest:${searchId}` }
      const picked = sec.doc.autoManaged === true
      const title = picked ? 'Homes picked for you' : `“${sec.doc.name}”`
      const criteria = describeCriteria(sec.doc.filters || {}, sec.doc.polygons || [])
      const editUrl = cc
        ? ''
        : (
            await this.magicLink.generate({
              userId,
              purpose: 'site_saved_search_digest',
              destinationPath: `/account/saved-searches/${searchId}?edit=1`,
              ttlDays: MAGIC_TTL_DAYS,
            })
          ).url
      const stopUrl = stopAlertUrl(baseUrl, email, searchId)
      const links = [
        editUrl ? `<a href="${esc(editUrl)}" style="color:${GOLD_TEXT};">Change my criteria</a>` : '',
        `<a href="${esc(stopUrl)}" style="color:${GOLD_TEXT};">Stop this alert</a>`,
      ].filter(Boolean).join(' · ')
      parts.push(
        `<h2 style="font-family:${SANS};margin:26px 0 6px;font-size:18px;line-height:1.3;color:#1a1a1a;">${sec.shown.length} for ${esc(title)}</h2>`,
        `<p style="font-family:${SANS};margin:0 0 16px;font-size:14px;line-height:1.55;color:#555555;border-left:2px solid ${GOLD};padding:2px 0 2px 12px;">${picked ? 'Based on the homes you’ve been looking at' : `Your search: ${esc(criteria)}`}<br />${links}</p>`,
        listingCards(sec.shown, { first: !sec.doc.lastDigestAt, cc, baseUrl, siteUrl: brand.siteUrl, engagement }),
      )
      textParts.push(`${sec.shown.length} for ${title}${picked ? '' : ` (${criteria})`}`, ...(editUrl ? [`Change my criteria: ${editUrl}`] : []), `Stop this alert: ${stopUrl}`)
    }

    const viewUrl = cc
      ? `${brand.siteUrl}/search`
      : (
          await this.magicLink.generate({
            userId,
            purpose: 'site_saved_search_digest',
            destinationPath: '/account/saved-searches',
            ttlDays: MAGIC_TTL_DAYS,
          })
        ).url
    const subject = `${total} new home${total === 1 ? '' : 's'} for your ${sections.length} searches`
    const headline = `${total} new home${total === 1 ? '' : 's'} for your searches`
    const body = [
      paragraph(`New listings for each of your ${sections.length} searches, together in one email. A home that fits more than one search shows once.`),
      ...parts,
      button(cc ? 'Search homes' : 'See all my updates', viewUrl),
    ].join('')
    const agent = await agentForRecipient(email)
    const pixel = openPixelTag(baseUrl, { email, campaign: `digest:${String(first.doc._id)}` })
    const html = brandEmail({
      headline,
      agent,
      brand,
      unsubscribeAll: unsubscribeAllUrl(email),
      body: body + pixel,
      why: `You get this because you saved searches on ${brand.domainDisplay}.`,
      stop: { url: unsubscribeAllUrl(email), label: 'Stop all my alerts' },
    })
    const text = [...textParts, `View: ${viewUrl}`].join('\n\n')
    const result = await this.sendgrid.send({
      to: { email },
      fromName: agent.name,
      ...(cc && this.config.sendgrid.countryclub_from_email
        ? { fromEmail: this.config.sendgrid.countryclub_from_email }
        : {}),
      ...(cc ? { signInLinks: false } : {}),
      marketing: true,
      subject,
      html,
      text,
      customHeaders: {
        'List-Unsubscribe': `<${unsubscribeAllUrl(email)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      customArgs: {
        savedSearchId: String(first.doc._id),
        alertTier: first.pace.tier,
        combinedSearches: String(sections.length),
      },
    })
    if (result.skipped) return
    for (const sec of sections) {
      try {
        await logAlertEmail({
          searchId: String(sec.doc._id),
          userId,
          email,
          subject,
          mlsNumbers: sec.shown.map((l) => l.mlsNumber),
          tier: sec.pace.tier,
          messageId: result.messageId,
          sentAt: new Date(),
        })
      } catch (err) {
        this.logger.warn({ err, data: { searchId: String(sec.doc._id) } }, '[SiteDigest] send log failed')
      }
    }
  }

  private async sendDigestEmail(opts: {
    email: string
    userId: string
    searchId: string
    searchName: string
    criteria: string
    tier: string
    listings: CrmListingPreview[]
    remainingCount: number
    /** Set for a copy: the lead's first name. No sign-in links go in a copy. */
    copyFrom?: string
    /** Who the copy is for; changes the intro line. Default household. */
    copyRole?: CopyRole
    /** "Homes picked for you" (auto search): own headline and intro. */
    picked?: boolean
    /** First email of a new search: today's matches, not "new" listings. */
    first?: boolean
    /** 'countryclub': a Country Club lead's search, sent as FloridaCountryClubHomes. */
    site?: 'countryclub'
  }): Promise<void> {
    const baseUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    // Country Club leads (Andy 2026-12-14): their emails, listing links and
    // buttons are FloridaCountryClubHomes. Stop links and the open pixel stay
    // on this backend's site, which handles them.
    const cc = opts.site === 'countryclub'
    const brand = cc
      ? { siteUrl: countryclubTenant.brand.siteUrl.replace(/\/$/, ''), domainDisplay: countryclubTenant.brand.domainDisplay }
      : { siteUrl: baseUrl, domainDisplay: backendTenant.brand.domainDisplay }
    const copy = opts.copyFrom !== undefined
    // A copy must not carry the lead's sign-in links; nor may a Country Club
    // email (the search lives on this site, not theirs).
    const editUrl = copy || cc
      ? ''
      : (
          await this.magicLink.generate({
            userId: opts.userId,
            purpose: 'site_saved_search_digest',
            destinationPath: `/account/saved-searches/${opts.searchId}?edit=1`,
            ttlDays: MAGIC_TTL_DAYS,
          })
        ).url
    const viewUrl = copy || cc
      ? `${brand.siteUrl}/search`
      : (
          await this.magicLink.generate({
            userId: opts.userId,
            purpose: 'site_saved_search_digest',
            destinationPath: `/account/saved-searches/${opts.searchId}`,
            ttlDays: MAGIC_TTL_DAYS,
          })
        ).url
    const engagement = { email: opts.email, campaign: `digest:${opts.searchId}` }
    const stopUrl = stopAlertUrl(baseUrl, opts.email, opts.searchId)
    const n = opts.listings.length
    const subject = opts.first
      ? `${n} home${n === 1 ? '' : 's'} that match “${opts.searchName}”`
      : n === 1
        ? `1 new listing matches “${opts.searchName}”`
        : `${n} new listings match “${opts.searchName}”`

    const cards = listingCards(opts.listings, { first: opts.first, cc, baseUrl, siteUrl: brand.siteUrl, engagement })

    const picked = opts.picked === true
    const headline = copy
      ? `${n} new home${n === 1 ? '' : 's'} for ${opts.copyFrom}’s search`
      : picked
        ? `${n} ${opts.first ? '' : 'new '}home${n === 1 ? '' : 's'} picked for you`
        : opts.first
          ? `${n} home${n === 1 ? '' : 's'} for “${opts.searchName}”`
          : `${n} new home${n === 1 ? '' : 's'} for “${opts.searchName}”`
    const intro = copy
      ? `${esc(copyIntro(opts.copyRole, opts.copyFrom))} <strong>${n}</strong> new listing${n === 1 ? '' : 's'} match <strong>${esc(opts.searchName)}</strong>.`
      : picked
        ? `Based on the homes you’ve been looking at, these new listings look like a fit.`
        : opts.first
          ? `Here are the newest homes on the market that match your search. We’ll email you when new ones come up.`
          : `<strong>${n}</strong> new listing${n === 1 ? '' : 's'} match your saved search.`
    const body = [
      paragraph(intro),
      `<p style="font-family:${SANS};margin:0 0 22px;font-size:14px;line-height:1.55;color:#555555;border-left:2px solid ${GOLD};padding:2px 0 2px 12px;">${copy ? `${esc(opts.copyFrom)}’s search` : 'Your search'}: ${esc(opts.criteria)}${copy ? '' : cc ? '<br />To change it, contact your agent below.' : `<br /><a href="${esc(editUrl)}" style="color:${GOLD_TEXT};">Change my criteria</a>`}</p>`,
      cards,
      opts.remainingCount > 0
        ? paragraph(`We’ll send up to ${CRM_BATCH_SIZE} more tomorrow (${opts.remainingCount.toLocaleString()} still queued).`, true)
        : '',
      button(copy || cc ? 'Search homes' : 'See all my updates', viewUrl),
    ].join('')
    const agent = await agentForRecipient(opts.email)
    const html = brandEmail({
      headline,
      agent,
      brand,
      unsubscribeAll: unsubscribeAllUrl(opts.email),
      body: body + openPixelTag(baseUrl, engagement),
      why: copy
        ? `You get these copies because ${opts.copyFrom} added you to their home search on ${brand.domainDisplay}.`
        : `You get this because you saved this search on ${brand.domainDisplay}.`,
      stop: { url: stopUrl, label: copy ? 'Stop these copies' : 'Stop this alert' },
    })

    const text = [
      copy
        ? copyIntro(opts.copyRole, opts.copyFrom)
        : '',
      `${copy ? `${opts.copyFrom}'s` : 'Your'} search: ${opts.criteria}`,
      `${n} new listing${n === 1 ? '' : 's'} match “${opts.searchName}”.`,
      opts.remainingCount > 0
        ? `${opts.remainingCount} more will be emailed tomorrow.`
        : '',
      `${copy || cc ? 'Search homes' : 'View'}: ${viewUrl}`,
      copy ? '' : cc ? 'To change your search, contact your agent.' : `Change my criteria: ${editUrl}`,
      `${copy ? 'Stop these copies' : 'Stop this alert'}: ${stopUrl}`,
    ]
      .filter(Boolean)
      .join('\n\n')

    const result = await this.sendgrid.send({
      to: { email: opts.email },
      fromName: agent.name,
      ...(cc && this.config.sendgrid.countryclub_from_email
        ? { fromEmail: this.config.sendgrid.countryclub_from_email }
        : {}),
      ...(cc ? { signInLinks: false } : {}),
      marketing: true,
      subject,
      html,
      text,
      customHeaders: {
        'List-Unsubscribe': `<${stopUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      customArgs: {
        savedSearchId: opts.searchId,
        alertTier: opts.tier,
        ...(copy ? { coBuyerCopy: 'true', copyRole: opts.copyRole || 'household' } : {}),
      },
    })
    if (result.skipped) return
    try {
      await logAlertEmail({
        searchId: opts.searchId,
        userId: opts.userId,
        email: opts.email,
        subject,
        mlsNumbers: opts.listings.map((l) => l.mlsNumber),
        tier: opts.tier,
        messageId: result.messageId,
        sentAt: new Date(),
      })
    } catch (err) {
      this.logger.warn({ err, data: { searchId: opts.searchId } }, '[SiteDigest] send log failed')
    }
  }

  private toApiShape(doc: ISavedSearch): SiteDigestApiShape {
    const filters = (doc.filters || {}) as Record<string, unknown>
    const listingStatus = String(filters['listingStatus'] || 'active')
    const type = listingStatus === 'rent' ? 'lease' : 'sale'
    const cities = filters['city']
    const neighborhoods = filters['neighborhood']
    const polygons = doc.polygons || []
    const includes = polygons.filter((p) => p.type === 'include').map((p) => p.coords)
    const excludes = polygons
      .filter((p) => p.type === 'exclude')
      .map((p) => p.coords as [number, number][])

    return {
      searchId: String(doc._id),
      clientId: doc.repliersClientId || 0,
      name: doc.name,
      notificationFrequency: doc.alertFrequency || 'daily',
      deliveryMode: 'site_digest',
      deliveryStatus: doc.deliveryStatus,
      status: doc.deliveryStatus === 'active',
      autoManaged: doc.autoManaged === true,
      type,
      class: Array.isArray(filters['class'])
        ? (filters['class'] as string[])
        : ['residential'],
      customFilters: filters,
      cities: Array.isArray(cities)
        ? (cities as string[])
        : cities
          ? [String(cities)]
          : undefined,
      neighborhoods: neighborhoods as string | string[] | undefined,
      minBeds: typeof filters['minBeds'] === 'number' ? filters['minBeds'] : undefined,
      minBaths: typeof filters['minBaths'] === 'number' ? filters['minBaths'] : undefined,
      minPrice: typeof filters['minPrice'] === 'number' ? filters['minPrice'] : undefined,
      maxPrice: typeof filters['maxPrice'] === 'number' ? filters['maxPrice'] : undefined,
      minGarageSpaces:
        typeof filters['minGarageSpaces'] === 'number'
          ? filters['minGarageSpaces']
          : undefined,
      minParkingSpaces:
        typeof filters['minParkingSpaces'] === 'number'
          ? filters['minParkingSpaces']
          : undefined,
      maxMaintenanceFee:
        typeof filters['maxMaintenanceFee'] === 'number'
          ? filters['maxMaintenanceFee']
          : undefined,
      map: includes.length ? includes : undefined,
      excludePolygons: excludes.length ? excludes : undefined,
      polygons: polygons.length ? polygons : undefined,
      pendingCount: (doc.pendingMlsNumbers || []).length,
      sentCount: (doc.sentMlsNumbers || []).length,
      newCount: doc.newCount || 0,
      lastAlertedAt: doc.lastAlertedAt,
      lastDigestAt: doc.lastDigestAt,
      lastDigestMlsNumbers: [...(doc.lastDigestMlsNumbers || [])],
      pendingMlsNumbers: [...(doc.pendingMlsNumbers || [])],
      totalMatchCount: doc.totalMatchCount,
      createdAt: doc.createdAt,
      ...(doc.pausedReason ? { pausedReason: doc.pausedReason } : {}),
      ...(doc.sendTier ? { sendTier: doc.sendTier } : {}),
    }
  }

  /**
   * "Stop this alert": pause just this search (not a global unsubscribe).
   * From a co-buyer's copy, only their copies of this search stop.
   */
  async stopFromEmail(
    searchId: string,
    email: string,
  ): Promise<(ISavedSearch & { stoppedCopy?: boolean }) | null> {
    if (!isMongoObjectId(searchId)) return null
    const lower = email.toLowerCase()
    const copyDoc = await SavedSearchModel.findOneAndUpdate(
      { _id: searchId, deliveryMode: 'site_digest', email: { $ne: lower } },
      { $addToSet: { copyStoppedEmails: lower } },
      { returnDocument: 'after' },
    )
    if (copyDoc) return Object.assign(copyDoc, { stoppedCopy: true })
    const doc = await SavedSearchModel.findOneAndUpdate(
      { _id: searchId, email: email.toLowerCase(), deliveryMode: 'site_digest' },
      { $set: { deliveryStatus: 'paused', pausedReason: 'lead_stopped' } },
      { returnDocument: 'after' },
    )
    // Same rule as a pause in update(): stopping the auto-search stops it for
    // good; stopping one of their own searches holds the auto-search.
    if (doc) {
      await SiteUserModel.updateOne(
        { _id: doc.userId },
        { $set: doc.autoManaged ? { autoSearchOptOut: true } : { autoSearchHeld: true } },
      )
    }
    return doc
  }
}

/** Signed one-click link that pauses one search. Served through the site's /backend rewrite. */
/** First line of a copied alert, by who the copy is for. */
export function copyIntro(role: CopyRole | undefined, from = 'Your co-buyer'): string {
  if (role === 'agent') return `Your copy of ${from}’s alert, as you asked.`
  if (role === 'cc') return `${from}’s agent copied you on this alert.`
  return `You’re shopping with ${from}, so you get a copy of their alert.`
}

export function stopAlertUrl(siteUrl: string, email: string, searchId: string): string {
  const token = signEngagementToken({
    email,
    purpose: 'stop',
    campaign: `digest:${searchId}`,
    ttlDays: 400,
  })
  return `${siteUrl}/backend/saved-search-alerts/stop/${encodeURIComponent(token)}`
}
