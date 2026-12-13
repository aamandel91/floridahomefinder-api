/**
 * CRM site-batch saved searches — for filter sets that exceed Repliers'
 * 100 initial-match cap.
 *
 * Flow:
 * 1. Snapshot matching MLS numbers (up to MAX_SNAPSHOT).
 * 2. Email the first BATCH_SIZE immediately (welcome + listings).
 * 3. Daily cron emails the next BATCH_SIZE until the queue is empty.
 */

import type { Logger } from 'pino'
import { alertEmailHistory, alertEmailStats } from './alertEmailLog.js'
import type { AppConfig } from '../config.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SavedSearchModel, type ISavedSearch } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import type ListingsService from './listings.js'
import type MagicLinkService from './magicLink.js'
import type SendGridService from './sendgrid.js'
import type { CrmListingPreview } from './crmSavedSearchEmail.js'
import { openPixelTag, trackedListingUrl } from './emailEngagement.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { mlsCriteriaToParams, type MlsCriteria } from './mlsCriteria.js'
import {
  RplClass,
  RplSortBy,
  RplStatus,
  RplType,
} from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'

export const CRM_BATCH_SIZE = 100
export const CRM_MAX_SNAPSHOT = 2000

const GOLD = '#7d6824'
const NAVY = '#0F1621'
const MAGIC_TTL_DAYS = 30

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

function asStringList(value: unknown): string[] {
  if (!value) return []
  const list = Array.isArray(value) ? value : [value]
  return list.map((v) => String(v).trim()).filter(Boolean)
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

/** Map CRM/widget Filters → Repliers listings search params. */
export function filtersToListingsSearchParams(
  filters: Record<string, unknown>,
): Partial<RplListingsSearchDto> {
  // Agent-built MLS criteria define the whole search on their own.
  if (filters['mls'] && typeof filters['mls'] === 'object') {
    return {
      ...mlsCriteriaToParams(filters['mls'] as MlsCriteria),
      sortBy: RplSortBy.createdOnDesc,
    } as Partial<RplListingsSearchDto>
  }
  const listingStatus = String(filters['listingStatus'] || 'active')
  const type =
    listingStatus === 'rent' ? [RplType.Lease] : [RplType.Sale]
  const status =
    listingStatus === 'sold'
      ? [RplStatus.U]
      : listingStatus === 'all'
        ? [RplStatus.A, RplStatus.U]
        : [RplStatus.A]

  const styles = asStringList(filters['style'])
  const listingType = filters['listingType'] as string | undefined
  let classes: RplClass[]
  if (styles.length) {
    classes = [RplClass.condo, RplClass.residential]
  } else if (listingType === 'condo') {
    classes = [RplClass.condo]
  } else if (listingType === 'allListings') {
    classes = [RplClass.residential, RplClass.condo]
  } else if (
    listingType === 'commercial' ||
    listingType === 'land' ||
    listingType === 'business'
  ) {
    classes = [RplClass.commercial]
  } else {
    classes = [RplClass.residential]
  }

  const params: Partial<RplListingsSearchDto> = {
    type,
    status,
    class: classes,
    sortBy: RplSortBy.createdOnDesc,
  }

  const cities = asStringList(filters['city'])
  const areas = asStringList(filters['area'])
  const neighborhoods = asStringList(filters['neighborhood'])
  if (cities.length) params.city = cities
  if (areas.length) params.area = areas
  if (neighborhoods.length) params.neighborhood = neighborhoods

  const num = (key: string) => {
    const v = filters[key]
    return typeof v === 'number' && v > 0 ? v : undefined
  }
  if (num('minPrice')) params.minPrice = num('minPrice')
  if (num('maxPrice')) params.maxPrice = num('maxPrice')
  if (num('minBeds')) params.minBeds = num('minBeds')
  if (num('maxBeds')) params.maxBeds = num('maxBeds')
  if (num('minBaths')) params.minBaths = num('minBaths')
  if (num('minSqft')) params.minSqft = num('minSqft')
  if (num('maxSqft')) params.maxSqft = num('maxSqft')
  // Repliers DTO types year as date-string; runtime Joi accepts year integers.
  if (num('minYearBuilt')) {
    ;(params as Record<string, unknown>)['minYearBuilt'] = num('minYearBuilt')
  }
  if (num('maxYearBuilt')) params.maxYearBuilt = num('maxYearBuilt')
  if (num('minGarageSpaces')) params.minGarageSpaces = num('minGarageSpaces')
  if (num('minParkingSpaces')) params.minParkingSpaces = num('minParkingSpaces')

  if (styles.length) params.style = styles
  const amenities = asStringList(filters['amenities'])
  if (amenities.length) params.amenities = amenities
  if (filters['waterfront'] === 'Y' || filters['waterfront'] === 'N') {
    params.waterfront = filters['waterfront'] as RplListingsSearchDto['waterfront']
  }
  if (typeof filters['maxMaintenanceFee'] === 'number') {
    params.maxMaintenanceFee = filters['maxMaintenanceFee'] as number
  }

  // MLS yes/no features (auto-search "Homes picked for you"; same raw
  // fields the site's filter bar and niche pages use).
  if (typeof filters['zip'] === 'string' && filters['zip']) params.zip = filters['zip']
  if (filters['pool'] === 'Y') params['raw.PoolPrivateYN'] = 'true'
  if (filters['senior55'] === 'Y') params['raw.SeniorCommunityYN'] = 'true'
  if (filters['senior55'] === 'N') params['raw.SeniorCommunityYN'] = 'false'
  if (filters['membership'] === 'Y') params['raw.CustomProperty_MembershipRequiredYN'] = 'True'
  if (filters['gated'] === 'Y') params['raw.CommunityFeatures'] = 'contains:Gated'
  if (filters['golf'] === 'Y') {
    params.amenities = [...new Set([...(params.amenities || []), 'Golf Course'])]
  }

  return params
}

export type CrmBatchCreateInput = {
  email: string
  firstName?: string
  lastName?: string
  fullName?: string
  phone?: string
  suresendPersonId?: string
  repliersClientId: number
  searchName: string
  filters: Record<string, unknown>
  alertFrequency?: string
  notes?: string
}

export class CrmSavedSearchBatchService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
    private listings: ListingsService,
    private sendgrid: SendGridService,
    private magicLink: MagicLinkService,
  ) {}

  async createAndSendFirstBatch(input: CrmBatchCreateInput): Promise<{
    searchId: string
    totalMatchCount: number
    queuedCount: number
    sentToday: number
    email: { sent: boolean; skipped?: string }
    listings: CrmListingPreview[]
  }> {
    const email = input.email.trim().toLowerCase()
    if (!email) throw new Error('email is required')
    if (!input.searchName?.trim()) throw new Error('searchName is required')

    const user = await this.findOrCreateSiteUser(input)

    // S-43: same client + same filters → return existing (retry / double-click).
    const criteriaKey = savedSearchCriteriaKey({ filters: input.filters })
    const existingBatch = await SavedSearchModel.findOne({
      userId: user._id,
      source: 'crm_widget',
      deliveryMode: 'site_batch',
      criteriaKey,
    })
    if (existingBatch) {
      this.logger.info(
        { data: { searchId: String(existingBatch._id), email } },
        '[CrmSavedSearchBatch] duplicate create — returning existing search',
      )
      return {
        searchId: String(existingBatch._id),
        totalMatchCount: existingBatch.totalMatchCount || 0,
        queuedCount:
          (existingBatch.pendingMlsNumbers?.length || 0) +
          (existingBatch.sentMlsNumbers?.length || 0),
        sentToday: existingBatch.sentMlsNumbers?.length || 0,
        email: { sent: false, skipped: 'already-exists' },
        listings: [],
      }
    }

    const { mlsNumbers, totalCount, previewsByMls } =
      await this.snapshotMatches(input.filters)

    if (!mlsNumbers.length) {
      throw new Error('No listings match these filters')
    }

    const firstBatch = mlsNumbers.slice(0, CRM_BATCH_SIZE)
    const pending = mlsNumbers.slice(CRM_BATCH_SIZE)

    let doc
    try {
      doc = await SavedSearchModel.create({
        userId: user._id,
        criteriaKey,
        name: input.searchName.trim(),
        filters: input.filters,
        polygons: [],
        alertFrequency: input.alertFrequency || 'daily',
        source: 'crm_widget',
        deliveryMode: 'site_batch',
        deliveryStatus: pending.length ? 'active' : 'completed',
        email,
        suresendPersonId: input.suresendPersonId,
        repliersClientId: input.repliersClientId,
        notes: input.notes,
        totalMatchCount: totalCount,
        pendingMlsNumbers: pending,
        sentMlsNumbers: firstBatch,
        lastAlertedAt: new Date(),
        newCount: firstBatch.length,
      })
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: number }).code === 11000
      ) {
        const raced = await SavedSearchModel.findOne({
          userId: user._id,
          deliveryMode: 'site_batch',
          criteriaKey,
        })
        if (raced) {
          return {
            searchId: String(raced._id),
            totalMatchCount: raced.totalMatchCount || 0,
            queuedCount:
              (raced.pendingMlsNumbers?.length || 0) +
              (raced.sentMlsNumbers?.length || 0),
            sentToday: raced.sentMlsNumbers?.length || 0,
            email: { sent: false, skipped: 'already-exists' },
            listings: [],
          }
        }
      }
      throw err
    }

    const listings = firstBatch
      .map((mls) => previewsByMls.get(mls))
      .filter((x): x is CrmListingPreview => Boolean(x))

    const emailResult = await this.sendBatchEmail({
      email,
      fullName: input.fullName,
      firstName: input.firstName,
      userId: String(user._id),
      searchId: String(doc._id),
      searchName: input.searchName.trim(),
      listings,
      batchIndex: 1,
      totalMatchCount: totalCount,
      remainingCount: pending.length,
      isWelcome: true,
    })

    this.logger.info(
      {
        data: {
          searchId: String(doc._id),
          email,
          totalMatchCount: totalCount,
          sentToday: firstBatch.length,
          remaining: pending.length,
        },
      },
      '[CrmSavedSearchBatch] created site-batch search',
    )

    return {
      searchId: String(doc._id),
      totalMatchCount: totalCount,
      queuedCount: mlsNumbers.length,
      sentToday: firstBatch.length,
      email: emailResult,
      listings,
    }
  }

  /** Daily drip: next 100 listings for each due site-batch search. */
  async processDueBatches(limit = 25): Promise<{
    processed: number
    emailed: number
    completed: number
    errors: number
  }> {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    const due = await SavedSearchModel.find({
      deliveryMode: 'site_batch',
      deliveryStatus: 'active',
      source: 'crm_widget',
      $or: [
        { lastAlertedAt: { $exists: false } },
        { lastAlertedAt: { $lt: startOfToday } },
      ],
      pendingMlsNumbers: { $exists: true, $not: { $size: 0 } },
    })
      .sort({ lastAlertedAt: 1 })
      .limit(limit)

    let emailed = 0
    let completed = 0
    let errors = 0

    for (const doc of due) {
      try {
        const result = await this.sendNextBatch(doc)
        if (result.sent) emailed += 1
        if (result.completed) completed += 1
      } catch (err) {
        errors += 1
        this.logger.error(
          { err, data: { searchId: String(doc._id) } },
          '[CrmSavedSearchBatch] digest failed',
        )
      }
    }

    return {
      processed: due.length,
      emailed,
      completed,
      errors,
    }
  }

  async listForClient(opts: {
    email?: string
    repliersClientId?: number
  }): Promise<
    Array<{
      searchId: string
      name: string
      source: 'site_batch' | 'site_digest'
      deliveryStatus: string
      totalMatchCount?: number
      pendingCount: number
      sentCount: number
      notificationFrequency?: string
      filters?: Record<string, unknown>
      createdAt?: Date
      pausedReason?: string
      sendTier?: string
      emailsSent?: number
      opens?: number
      clicks?: number
      lastOpenedAt?: Date
      lastClickedAt?: Date
      recentEmails?: Array<{
        sentAt: Date
        subject: string
        homes: number
        opens: number
        clicks: number
        clickedMlsNumbers: string[]
      }>
    }>
  > {
    const email = opts.email?.trim().toLowerCase()
    const query: Record<string, unknown> = {
      source: 'crm_widget',
      deliveryMode: 'site_batch',
    }
    if (email) query['email'] = email
    else if (opts.repliersClientId)
      query['repliersClientId'] = opts.repliersClientId
    else return []

    // The lead's own site searches (daily digests) show in the widget too,
    // with their email history, so the agent sees what alerts the lead gets.
    const [batchDocs, digestDocs] = await Promise.all([
      SavedSearchModel.find(query).sort({ createdAt: -1 }).limit(100).lean(),
      email
        ? SavedSearchModel.find({ email, deliveryMode: 'site_digest' })
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
    ])

    const digestIds = digestDocs.map((d) => String(d._id))
    const stats = await alertEmailStats(digestIds).catch(() => new Map())
    const histories = await Promise.all(
      digestIds.map((id) => alertEmailHistory(id, 10).catch(() => [])),
    )

    const digests = digestDocs.map((d, i) => {
      const st = stats.get(String(d._id))
      return {
        searchId: String(d._id),
        name: d.name,
        source: 'site_digest' as const,
        deliveryStatus: d.deliveryStatus,
        totalMatchCount: d.totalMatchCount,
        pendingCount: (d.pendingMlsNumbers || []).length,
        sentCount: (d.sentMlsNumbers || []).length,
        notificationFrequency: d.sendTier || 'daily',
        filters: d.filters,
        createdAt: d.createdAt,
        ...(d.pausedReason ? { pausedReason: d.pausedReason } : {}),
        ...(d.sendTier ? { sendTier: d.sendTier } : {}),
        emailsSent: st?.emailsSent ?? 0,
        opens: st?.opens ?? 0,
        clicks: st?.clicks ?? 0,
        ...(st?.lastOpenedAt ? { lastOpenedAt: st.lastOpenedAt } : {}),
        ...(st?.lastClickedAt ? { lastClickedAt: st.lastClickedAt } : {}),
        recentEmails: (histories[i] || []).map((h) => ({
          sentAt: h.sentAt,
          subject: h.subject,
          homes: (h.mlsNumbers || []).length,
          opens: h.opens,
          clicks: h.clicks,
          clickedMlsNumbers: h.clickedMlsNumbers || [],
        })),
      }
    })

    const batches = batchDocs.map((d) => ({
      searchId: String(d._id),
      name: d.name,
      source: 'site_batch' as const,
      deliveryStatus: d.deliveryStatus,
      totalMatchCount: d.totalMatchCount,
      pendingCount: (d.pendingMlsNumbers || []).length,
      sentCount: (d.sentMlsNumbers || []).length,
      notificationFrequency: d.alertFrequency,
      filters: d.filters,
      createdAt: d.createdAt,
    }))
    return [...digests, ...batches]
  }

  async deleteForClient(
    searchId: string,
    opts: { email?: string; repliersClientId?: number },
  ): Promise<boolean> {
    const query: Record<string, unknown> = {
      _id: searchId,
      source: 'crm_widget',
      deliveryMode: 'site_batch',
    }
    if (opts.email) query['email'] = opts.email.trim().toLowerCase()
    else if (opts.repliersClientId)
      query['repliersClientId'] = opts.repliersClientId
    else return false

    const result = await SavedSearchModel.deleteOne(query)
    return result.deletedCount === 1
  }

  private async sendNextBatch(doc: ISavedSearch): Promise<{
    sent: boolean
    completed: boolean
  }> {
    const pending = [...(doc.pendingMlsNumbers || [])]
    if (!pending.length) {
      doc.deliveryStatus = 'completed'
      await doc.save()
      return { sent: false, completed: true }
    }

    const batch = pending.splice(0, CRM_BATCH_SIZE)
    const listings = await this.fetchPreviews(batch)
    const email = (doc.email || '').toLowerCase()
    if (!email) {
      throw new Error('Saved search missing email')
    }

    const userId = String(doc.userId)
    const batchIndex =
      Math.floor((doc.sentMlsNumbers?.length || 0) / CRM_BATCH_SIZE) + 1

    await this.sendBatchEmail({
      email,
      userId,
      searchId: String(doc._id),
      searchName: doc.name,
      listings,
      batchIndex,
      totalMatchCount: doc.totalMatchCount || 0,
      remainingCount: pending.length,
      isWelcome: false,
    })

    doc.pendingMlsNumbers = pending
    doc.sentMlsNumbers = [...(doc.sentMlsNumbers || []), ...batch]
    doc.lastAlertedAt = new Date()
    doc.newCount = batch.length
    if (!pending.length) doc.deliveryStatus = 'completed'
    await doc.save()

    return { sent: true, completed: !pending.length }
  }

  private async snapshotMatches(filters: Record<string, unknown>): Promise<{
    mlsNumbers: string[]
    totalCount: number
    previewsByMls: Map<string, CrmListingPreview>
  }> {
    const base = filtersToListingsSearchParams(filters)
    await applyClubCommunityScope(base as { neighborhood?: string[] })

    const mlsNumbers: string[] = []
    const previewsByMls = new Map<string, CrmListingPreview>()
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
        const preview = listingPreview(raw)
        if (!preview) continue
        if (previewsByMls.has(preview.mlsNumber)) continue
        mlsNumbers.push(preview.mlsNumber)
        // Keep card data for the first batch only (memory).
        if (mlsNumbers.length <= CRM_BATCH_SIZE) {
          previewsByMls.set(preview.mlsNumber, preview)
        }
        if (mlsNumbers.length >= CRM_MAX_SNAPSHOT) break
      }

      const numPages = result.numPages ?? pageNum
      if (pageNum >= numPages) break
      pageNum += 1
    }

    return { mlsNumbers, totalCount, previewsByMls }
  }

  private async fetchPreviews(mlsNumbers: string[]): Promise<CrmListingPreview[]> {
    if (!mlsNumbers.length) return []
    const out: CrmListingPreview[] = []
    // Repliers accepts repeated mlsNumber; chunk to keep URLs reasonable.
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
          '[CrmSavedSearchBatch] preview fetch failed',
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

  private async findOrCreateSiteUser(input: CrmBatchCreateInput) {
    const email = input.email.trim().toLowerCase()
    const existing = await SiteUserModel.findOne({ email })
    if (existing) {
      const updates: Record<string, unknown> = {}
      if (!existing.repliersClientId && input.repliersClientId) {
        updates['repliersClientId'] = input.repliersClientId
      }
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
      repliersClientId: input.repliersClientId,
      favorites: [],
      searchHistory: [],
    })
  }

  private async sendBatchEmail(opts: {
    email: string
    fullName?: string
    firstName?: string
    userId: string
    searchId: string
    searchName: string
    listings: CrmListingPreview[]
    batchIndex: number
    totalMatchCount: number
    remainingCount: number
    isWelcome: boolean
  }): Promise<{ sent: boolean; skipped?: string }> {
    const { url: viewUrl } = await this.magicLink.generate({
      userId: opts.userId,
      purpose: 'crm_saved_search',
      destinationPath: '/account/saved-searches',
      ttlDays: MAGIC_TTL_DAYS,
    })

    const team = backendTenant.brand.teamName
    const baseUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
    const engagement = {
      email: opts.email,
      campaign: `batch:${opts.searchId}:${opts.isWelcome ? 'welcome' : `drip${opts.batchIndex}`}`,
    }
    const firstName =
      opts.firstName || opts.fullName?.split(/\s+/)[0] || undefined
    const greeting = firstName ? `Hi ${firstName},` : 'Hi,'

    const subject = opts.isWelcome
      ? `${team} found ${opts.totalMatchCount.toLocaleString()} homes for you`
      : `${team}: ${opts.listings.length} more homes from “${opts.searchName}”`

    const remainingNote =
      opts.remainingCount > 0
        ? `<p style="margin:12px 0 0;color:#555;font-size:14px;">We’ll send up to ${CRM_BATCH_SIZE} more matching homes tomorrow (${opts.remainingCount.toLocaleString()} still queued).</p>`
        : `<p style="margin:12px 0 0;color:#555;font-size:14px;">That’s all the matching homes we have for this search right now.</p>`

    const cards = opts.listings.length
      ? opts.listings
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
      : ''

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f7f5ef;font-family:Georgia,serif;">
      <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #ebe7db;">
        <div style="background:${NAVY};color:#fff;padding:20px 24px;">
          <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:${GOLD};">${escapeHtml(team)}</div>
          <div style="font-size:22px;font-weight:700;margin-top:6px;">${escapeHtml(opts.searchName)}</div>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 12px;font-size:16px;color:${NAVY};">${greeting}</p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#333;">
            ${
              opts.isWelcome
                ? `We saved a search matching <strong>${opts.totalMatchCount.toLocaleString()}</strong> homes. Here are the first <strong>${opts.listings.length}</strong>.`
                : `Here are the next <strong>${opts.listings.length}</strong> homes from your saved search.`
            }
          </p>
          ${cards}
          ${remainingNote}
          <p style="margin:20px 0 0;">
            <a href="${escapeHtml(viewUrl)}" style="display:inline-block;background:${GOLD};color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">View saved searches</a>
          </p>
        </div>
      </div>
      ${openPixelTag(baseUrl, engagement)}
    </body></html>`

    const text = [
      greeting,
      opts.isWelcome
        ? `We saved “${opts.searchName}” with ${opts.totalMatchCount} matching homes. Showing ${opts.listings.length} today.`
        : `Next ${opts.listings.length} homes from “${opts.searchName}”.`,
      opts.remainingCount > 0
        ? `${opts.remainingCount} more will be emailed in coming days.`
        : 'No more homes queued for this search.',
      `View: ${viewUrl}`,
    ].join('\n\n')

    const result = await this.sendgrid.send({
      to: { email: opts.email, name: opts.fullName || opts.firstName },
      fromName: team,
      subject,
      html,
      text,
    })

    if (result.skipped === 'sendgrid-disabled') {
      return { sent: false, skipped: 'sendgrid-disabled' }
    }
    return { sent: true }
  }
}
