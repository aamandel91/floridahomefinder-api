/**
 * Site saved-search daily digest.
 *
 * On create: silently baseline current matches into sentMlsNumbers (no email).
 * Daily cron: discover net-new MLS → pending queue → email up to BATCH_SIZE;
 * remainder carries to the next day. Empty pending → no email.
 */

import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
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
import type { CrmListingPreview } from './crmSavedSearchEmail.js'
import {
  CRM_BATCH_SIZE,
  CRM_MAX_SNAPSHOT,
  filtersToListingsSearchParams,
} from './crmSavedSearchBatch.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { openPixelTag, trackedListingUrl } from './emailEngagement.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import {
  buildSavedSearchUpdateActivity,
  diffCriteria,
} from './savedSearchUpdate.js'
import { RplStatus } from '../types/repliers.js'
import { alertPace, isEmailDue, latestDate, stageHold } from './alertPacing.js'
import { describeCriteria } from './savedSearchSummary.js'
import { logAlertEmail } from './alertEmailLog.js'
import { sendSmsAlert } from './smsAlerts.js'
import { emailEnabled } from './emailSwitches.js'
import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { findHouseholdContactsByEmail, findPersonStageByEmail } from './suresend.js'
import { alertCopyRecipients, displayFirstName } from './coBuyers.js'
import { extraCopyRecipients, type CopyRole } from './alertCopies.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { siteAlertFrequency } from './siteAlertFrequency.js'
import { savedSearchMap } from './savedSearchMap.js'

const GOLD = '#7d6824'
const NAVY = '#0F1621'
const MAGIC_TTL_DAYS = 30

function isDuplicateKeyError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000,
  )
}

function escapeHtml(s: string | undefined | null): string {
  if (!s) return ''
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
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

export class SiteSavedSearchDigestService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private listings: ListingsService,
    private sendgrid: SendGridService,
    private magicLink: MagicLinkService,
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
        // Silent baseline — already-known inventory, never emailed as "new".
        pendingMlsNumbers: [],
        sentMlsNumbers: mlsNumbers,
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
   * The scheduled daily run: every due search, `batchSize` at a time, so the
   * run doesn't stop at the first batch. A search that errors is not retried
   * in the same run.
   */
  async processAllDueDigests(batchSize = 100): Promise<{
    processed: number
    emailed: number
    skippedEmpty: number
    errors: number
  }> {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    return this.processAllInBatches(
      {
        deliveryMode: 'site_digest',
        deliveryStatus: 'active',
        source: 'site',
        alertFrequency: { $ne: 'instant' },
        $or: [
          { lastAlertedAt: { $exists: false } },
          { lastAlertedAt: { $lt: startOfToday } },
        ],
      },
      batchSize,
    )
  }

  private async processAllInBatches(
    query: Record<string, unknown>,
    batchSize: number,
    opts: { snapshotPages?: number } = {},
  ): Promise<{ processed: number; emailed: number; skippedEmpty: number; errors: number }> {
    const total = { processed: 0, emailed: 0, skippedEmpty: 0, errors: 0 }
    const seen: unknown[] = []
    for (;;) {
      const due = await SavedSearchModel.find({ ...query, _id: { $nin: seen } })
        .sort({ lastAlertedAt: 1 })
        .limit(batchSize)
      if (!due.length) break
      seen.push(...due.map((d) => d._id))
      const r = await this.processDocs(due, opts)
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
   * checked, since anything listed since the last run is on it.
   */
  async processInstantDigests(batchSize = 100): Promise<{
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
        alertFrequency: 'instant',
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

    for (const doc of due) {
      try {
        const result = await this.processOne(doc, stageFor, opts)
        if (result.sent) emailed += 1
        else skippedEmpty += 1
      } catch (err) {
        errors += 1
        this.logger.error(
          { err, data: { searchId: String(doc._id) } },
          '[SiteDigest] process failed',
        )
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
      return { sent: false }
    }
    // Admin email switch off: absorb new matches like a hold, so turning it
    // back on doesn't send a backlog.
    if (!(await emailEnabled(doc.autoManaged ? 'autoSearchAlerts' : 'savedSearchAlerts'))) {
      doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...(doc.pendingMlsNumbers || [])]
      doc.pendingMlsNumbers = []
      doc.lastAlertedAt = now
      doc.newCount = 0
      await doc.save()
      return { sent: false }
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
      return { sent: false }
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

    await this.sendDigestEmail({
      email,
      userId: String(doc.userId),
      searchId: String(doc._id),
      searchName: doc.name,
      criteria: describeCriteria(doc.filters || {}, doc.polygons || []),
      tier: pace.tier,
      listings,
      remainingCount: pending.length,
    })
    if (!doc.autoManaged) {
      void sendSmsAlert({
        userId: String(doc.userId),
        searchId: String(doc._id),
        searchName: doc.name,
        count: listings.length,
      }).catch((err) => this.logger.warn({ err }, '[SiteDigest] text alert failed'))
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

    return { sent: true }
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
        ? await SiteUserModel.find({ _id: { $in: user.coBuyerIds } })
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
    const fresh = mlsNumbers.filter((mls) => !known.has(mls))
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

    while (mlsNumbers.length < CRM_MAX_SNAPSHOT) {
      const params = {
        ...base,
        pageNum,
        resultsPerPage: pageSize,
        listings: true,
      } as RplListingsSearchDto

      const result = (await this.listings.search(params)) as {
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
  }): Promise<void> {
    const team = backendTenant.brand.teamName
    const baseUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    const copy = opts.copyFrom !== undefined
    // A copy must not carry the lead's sign-in links.
    const editUrl = copy
      ? ''
      : (
          await this.magicLink.generate({
            userId: opts.userId,
            purpose: 'site_saved_search_digest',
            destinationPath: `/account/saved-searches/${opts.searchId}?edit=1`,
            ttlDays: MAGIC_TTL_DAYS,
          })
        ).url
    const viewUrl = copy
      ? `${baseUrl}/search`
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
    const subject =
      n === 1
        ? `1 new listing matches “${opts.searchName}”`
        : `${n} new listings match “${opts.searchName}”`

    const remainingNote =
      opts.remainingCount > 0
        ? `<p style="margin:12px 0 0;color:#555;font-size:14px;">We’ll send up to ${CRM_BATCH_SIZE} more tomorrow (${opts.remainingCount.toLocaleString()} still queued).</p>`
        : ''

    const cards = opts.listings
      .map((l) => {
        const price = formatPrice(l.listPrice)
        const details = [
          l.beds != null ? `${l.beds} bed` : null,
          l.baths != null ? `${l.baths} bath` : null,
          l.sqft != null ? `${l.sqft} sqft` : null,
        ]
          .filter(Boolean)
          .join(' · ')
        const href = trackedListingUrl(`${baseUrl}${l.urlPath}`, {
          ...engagement,
          mlsNumber: l.mlsNumber,
        })
        const img = l.imageUrl
          ? `<img src="${escapeHtml(l.imageUrl)}" alt="" width="280" style="display:block;width:100%;max-width:280px;height:160px;object-fit:cover;border-radius:8px 8px 0 0;" />`
          : ''
        return `<a href="${escapeHtml(href)}" style="display:block;text-decoration:none;color:${NAVY};border:1px solid #ebe7db;border-radius:8px;overflow:hidden;margin:0 0 12px;">
              ${img}
              <div style="padding:12px 14px;">
                <div style="font-weight:700;font-size:16px;">${escapeHtml(price || 'Price on request')}</div>
                <div style="font-size:13px;color:#444;margin-top:4px;">${escapeHtml(l.addressLine)}</div>
                <div style="font-size:12px;color:#777;">${escapeHtml(l.cityLine)}</div>
                ${details ? `<div style="font-size:12px;color:#666;margin-top:4px;">${escapeHtml(details)}</div>` : ''}
              </div>
            </a>`
      })
      .join('')

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f7f5ef;font-family:Georgia,serif;">
      <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ebe7db;">
        <div style="background:${NAVY};color:#fff;padding:20px 24px;">
          <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:${GOLD};">${escapeHtml(team)}</div>
          <div style="font-size:22px;font-weight:700;margin-top:6px;">New matches</div>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 6px;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;color:#777;">${copy ? `${escapeHtml(opts.copyFrom)}’s search` : 'Your search'}</p>
          <p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#333;">${escapeHtml(opts.criteria)}</p>
          <p style="margin:0 0 18px;">
            ${copy ? '' : `<a href="${escapeHtml(editUrl)}" style="display:inline-block;border:1px solid ${GOLD};color:${GOLD};text-decoration:none;font-weight:700;font-size:13px;padding:8px 12px;border-radius:6px;margin:0 8px 6px 0;">Change my criteria</a>`}
            <a href="${escapeHtml(stopUrl)}" style="display:inline-block;border:1px solid #bbb;color:#555;text-decoration:none;font-weight:700;font-size:13px;padding:8px 12px;border-radius:6px;margin:0 0 6px;">${copy ? 'Stop these copies' : 'Stop this alert'}</a>
          </p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#333;">
            ${
              copy
                ? `${escapeHtml(copyIntro(opts.copyRole, opts.copyFrom))} <strong>${n}</strong> new listing${n === 1 ? '' : 's'} match <strong>${escapeHtml(opts.searchName)}</strong>.`
                : `<strong>${n}</strong> new listing${n === 1 ? '' : 's'} match your saved search
            <strong>${escapeHtml(opts.searchName)}</strong>.`
            }
          </p>
          ${cards}
          ${remainingNote}
          <p style="margin:20px 0 0;">
            <a href="${escapeHtml(viewUrl)}" style="display:inline-block;background:${GOLD};color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">${copy ? 'Search homes' : 'View updates'}</a>
          </p>
        </div>
      </div>
      ${openPixelTag(baseUrl, engagement)}
    </body></html>`

    const text = [
      copy
        ? copyIntro(opts.copyRole, opts.copyFrom)
        : '',
      `${copy ? `${opts.copyFrom}'s` : 'Your'} search: ${opts.criteria}`,
      `${n} new listing${n === 1 ? '' : 's'} match “${opts.searchName}”.`,
      opts.remainingCount > 0
        ? `${opts.remainingCount} more will be emailed tomorrow.`
        : '',
      `${copy ? 'Search homes' : 'View'}: ${viewUrl}`,
      copy ? '' : `Change my criteria: ${editUrl}`,
      `${copy ? 'Stop these copies' : 'Stop this alert'}: ${stopUrl}`,
    ]
      .filter(Boolean)
      .join('\n\n')

    const result = await this.sendgrid.send({
      to: { email: opts.email },
      fromName: team,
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
      { new: true },
    )
    if (copyDoc) return Object.assign(copyDoc, { stoppedCopy: true })
    const doc = await SavedSearchModel.findOneAndUpdate(
      { _id: searchId, email: email.toLowerCase(), deliveryMode: 'site_digest' },
      { $set: { deliveryStatus: 'paused', pausedReason: 'lead_stopped' } },
      { new: true },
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
