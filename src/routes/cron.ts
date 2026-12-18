import { Router, Request, Response } from 'express'
import dayjs from 'dayjs'
import config from '../config.js'
import { trackCronRequests, recordCronRun } from '../lib/cronRuns.js'
import { repliersListings, listingAlertsService, adminSettingsService, crmSavedSearchEmailService, crmSavedSearchBatchService, siteSavedSearchDigestService, mlsSubdivisionCurationService } from '../services/instances.js'
import { elasticsearchListingsService, elasticsearchSeoPagesService } from '../services/instances.js'
import { syncSeoPages } from '../services/seoPagesSync.js'
import { removeExpiredLeadTags } from '../services/leadTags.js'
import { processSavedHomeAlerts } from '../services/savedHomeAlerts.js'
import { processSoldAlerts } from '../services/soldAlerts.js'
import { processOpenHouseEmails } from '../services/openHouseEmail.js'
import { queueAllSiteUsers, syncLeadFields } from '../services/suresendLeadFields.js'
import { RplStandardStatus, RplStatus, RplType } from '../types/repliers.js'
import type { RplListingsSingle } from '../services/repliers/listings.js'
import { MlsCityModel } from '../models/City.js'
import type { ICityNeighborhood, ICityNeighborhoodStats } from '../models/City.js'
import { CityMarketStatsModel } from '../models/CityMarketStats.js'
import type { IMarketTimelineEntry } from '../models/CityMarketStats.js'
import { ClubModel } from '../models/Club.js'
import { CommunityAliasModel } from '../models/CommunityAlias.js'
import type { MergeType } from '../models/CommunityAlias.js'
import { importSierraPosts, type ImportPost } from '../services/blogImport.js'
import { activeCities, activeCounties, mlsPlaceName, slugify } from '../config/activeMarkets.js'
import { countyIsSelected } from '../lib/countyName.js'
import { PHOTO_SCORE_MIN_COVERAGE, buildSubTypeFilters, usesPhotoScores } from '../config/subTypes.js'
import { getNiches } from '../services/niches.js'
import { ROOM_OTHER, ROOM_PREMIUM_MIN_SALES, ROOM_PREMIUM_ROOMS, ROOM_UPDATED, SQFT_BANDS, buildRoomPremium, ppsfGroupFrom } from '../services/roomPremiums.js'
import type { IRoomPremium } from '../models/City.js'
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import { priceSegments, type PriceRange } from '../lib/repliersPriceSegments.js'
import { ES_SYNC_FIELDS, after429, boundsToMapParam, isListingExcluded } from '../lib/esListingSync.js'
import { setInRedis, invalidatePattern, getFromRedis, setListingSingleInRedis } from '../lib/listingsRedisCache.js'
import { refreshListingSitemapEsCache } from '../services/listingSitemapEs.js'
import { redisAvailable } from '../providers/redis.js'
import { runSoldListingIndexSync } from '../services/soldListingIndex.js'
import { syncAllNeighborhoodPages } from '../services/neighborhoodPages.js'
import { syncZipProfiles } from '../services/zipProfiles.js'
import { listingsService, statsService } from '../services/instances.js'
import { clubMarketStatsScope } from '../lib/clubMarketStatsScope.js'
import { runReverseProspecting, latestReverseProspectReport } from '../services/reverseProspecting.js'
import { repliersHeaders } from '../lib/repliersContext.js'

/** Convert an as-listed HOA amount to a monthly equivalent using MLS frequency. */
function hoaToMonthly(amount: number, frequency?: string | null): number {
  const r = (frequency ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  if (!r) return amount
  if (r.includes('semi') || r.includes('bi-annual') || r.includes('biannual')) return amount / 6
  if (r.includes('quarter')) return amount / 3
  if (r.includes('annual') || r.includes('yearly') || r === 'year') return amount / 12
  if (r.includes('week')) return (amount * 52) / 12
  return amount
}

// ── Repliers /locations helper (used by city-page-data-sync) ─────────────────

interface RepliersLocationEntry {
  name: string
  type: string
  address?: { city?: string; area?: string }
}

interface RepliersLocationsPage {
  page: number
  numPages: number
  locations: RepliersLocationEntry[]
}

async function fetchCountyNeighborhoodMap(
  county: string,
): Promise<Map<string, string[]>> {
  const headers = {
    ...repliersHeaders(),
    'Content-Type': 'application/json',
  }
  const collected: RepliersLocationEntry[] = []
  let page = 1
  let numPages = 1

  while (page <= numPages && page <= 50) {
    const url =
      `${config.repliers.base_url}/locations?` +
      `area=${encodeURIComponent(county)}&type=neighborhood` +
      `&dropCoordinates=true&pageSize=100&page=${page}`
    const res = await fetch(url, { headers })
    if (!res.ok) break
    const json = (await res.json()) as RepliersLocationsPage
    if (Array.isArray(json.locations)) collected.push(...json.locations)
    numPages = json.numPages ?? 1
    page++
  }

  const map = new Map<string, string[]>()
  for (const loc of collected) {
    const city = (loc.address?.city ?? '').trim().toLowerCase()
    const name = (loc.name ?? '').trim()
    if (!city || !name) continue
    if (!map.has(city)) map.set(city, [])
    map.get(city)!.push(name)
  }
  return map
}

const router = Router()

// Jobs page: log every authorized run.
router.use(trackCronRequests)

/**
 * Middleware: require CRON_SECRET header to protect this route.
 */
function requireCronSecret(req: Request, res: Response, next: () => void) {
  const secret = config.cron.secret
  if (!secret) {
    res.status(503).json({ error: 'Cron secret not configured' })
    return
  }
  if (req.headers['x-cron-secret'] !== secret) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

/**
 * POST /cron/listings-sync
 *
 * Fetches listings from every configured board and upserts them into
 * Elasticsearch (powers /listings/map-pins). Default: active and
 * unavailable listings updated since yesterday. Body `{ "full": true }`
 * (or `?full=1`) pulls every active listing for a cold start / weekly
 * rebuild.
 *
 * Auth: x-cron-secret: <CRON_SECRET>
 */
/**
 * POST /cron/blog-import: one-time import of the old Sierra blog posts.
 * Body: { posts: ImportPost[] } (an array, so the global XSS filter leaves the
 * HTML to cleanPostHtml, which keeps YouTube/Vimeo videos). Send in batches
 * under the 10 MB body limit. Auth: x-cron-secret: <CRON_SECRET>
 */
router.post('/blog-import', requireCronSecret, async (req: Request, res: Response) => {
  const posts = req.body?.posts
  if (!Array.isArray(posts) || posts.length === 0) {
    res.status(400).json({ error: 'Body must be { posts: [...] }' })
    return
  }
  const bad = posts.find(
    (p: Partial<ImportPost>) => !p?.slug || !p.title || !p.description || !p.content || !p.publishedAt,
  )
  if (bad) {
    res.status(400).json({ error: `Post is missing slug, title, description, content or publishedAt: ${bad?.slug ?? '?'}` })
    return
  }
  try {
    res.json(await importSierraPosts(posts as ImportPost[]))
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

/**
 * POST /cron/runs — the website's Vercel crons report their runs here.
 * Body: { job, status: 'ok'|'failed', startedAt, finishedAt?, httpStatus?, error?, trigger? }
 */
router.post('/runs', requireCronSecret, async (req: Request, res: Response) => {
  const b = (req.body ?? {}) as Record<string, unknown>
  const job = typeof b['job'] === 'string' ? b['job'].trim() : ''
  const startedAt = new Date(String(b['startedAt'] ?? ''))
  if (!/^[a-z0-9-]{1,64}$/.test(job) || Number.isNaN(startedAt.getTime())) {
    res.status(400).json({ error: 'job and startedAt are required' })
    return
  }
  const finishedAt = b['finishedAt'] ? new Date(String(b['finishedAt'])) : undefined
  await recordCronRun({
    job,
    source: 'website',
    status: b['status'] === 'failed' ? 'failed' : 'ok',
    httpStatus: typeof b['httpStatus'] === 'number' ? b['httpStatus'] : undefined,
    trigger: b['trigger'] === 'manual' ? 'manual' : 'schedule',
    error: typeof b['error'] === 'string' ? b['error'].slice(0, 500) : undefined,
    startedAt,
    finishedAt: finishedAt && !Number.isNaN(finishedAt.getTime()) ? finishedAt : undefined,
    durationMs: finishedAt ? finishedAt.getTime() - startedAt.getTime() : undefined,
  })
  res.status(204).end()
})

/** `recent` runs copy listings Repliers changed in this many minutes. */
const RECENT_SYNC_WINDOW_MIN = 40
const RECENT_SYNC_MAX_PAGES = 50

router.post('/listings-sync', requireCronSecret, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  if (req.query['recent'] === '1' || req.query['recent'] === 'true') {
    return syncRecentListings(res)
  }
  if (req.query['stale'] === '1' || req.query['stale'] === 'true') {
    return syncStaleListings(res, req.query['dry'] === '1')
  }
  const full =
    req.query['full'] === '1' ||
    req.query['full'] === 'true' ||
    (req.body && typeof req.body === 'object' && (req.body as { full?: unknown }).full === true)
  // minUpdatedOn is a date, so "since yesterday" already covers every hourly
  // run (48h re-copied ~24k listings every hour).
  const updatedOnMin = full
    ? undefined
    : dayjs().subtract(1, 'day').format('YYYY-MM-DD')
  // Full = every active listing (~90k). Off-market (U) history is 1.1M+ per
  // board, so it only enters through the incremental run (listings that left
  // the market since yesterday) and PDP views (/listings/sync-view).
  const statuses = full ? [RplStatus.A] : [RplStatus.A, RplStatus.U]
  const boardIds = config.settings.defaults.boardId
  const pageSize = 100 // Repliers max per page

  let totalIndexed = 0
  let totalSkipped = 0
  let totalUnchanged = 0
  let totalExcluded = 0
  const errors: string[] = []

  // Load the admin search area so we scope the Repliers fetch to the
  // configured bounds and drop any listing inside the exclude polygon.
  let mapParam: string | undefined
  let excludePolygon: [number, number][][] | null = null
  try {
    const searchArea = await adminSettingsService.getSearchAreaConfig()
    if (searchArea.bounds) mapParam = boundsToMapParam(searchArea.bounds)
    excludePolygon = searchArea.excludePolygon ?? null
  } catch {
    // Non-fatal — proceed without geo scoping rather than aborting the sync
  }

  try {
    await elasticsearchListingsService.ensureIndex()
    await elasticsearchListingsService.ensureSearchMappings()
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ error: `Failed to ensure ES index: ${msg}` })
    return
  }

  // ── Club-communities-only tenant scope ──────────────────────────────────
  // On the club tenant, pre-build the neighborhood scope once and inject it
  // into every page of the Repliers fetch so only club listings enter ES.
  const esScopeParams: Record<string, unknown> = {}
  await applyClubCommunityScope(esScopeParams)

  for (const boardId of boardIds) {
    const baseQuery = {
      boardId: [boardId],
      status: statuses,
      ...(updatedOnMin ? { minUpdatedOn: updatedOnMin } : {}),
      ...(mapParam ? { map: mapParam } : {}),
      ...esScopeParams,
    }
    // One Repliers search stops at ~10,000 rows, so walk price ranges that
    // each fit (board 175 alone has ~16k A+U updates in 48h and ~40k actives).
    let ranges: PriceRange[]
    try {
      ranges = await priceSegments(async (range) => {
        const probe = await after429(() => repliersListings.search({
          ...baseQuery,
          ...range,
          listings: false,
          resultsPerPage: 1,
        } as unknown as Parameters<typeof repliersListings.search>[0]))
        // Same pacing as the page walk: back-to-back probes hit 429.
        await new Promise((r) => setTimeout(r, 300))
        return probe.count ?? 0
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push(`board ${boardId} count: ${msg}`)
      continue
    }

    for (const range of ranges) {
      let page = 1
      let hasMore = true

      while (hasMore) {
        try {
          const result = await after429(() => repliersListings.search({
            ...baseQuery,
            ...range,
            pageNum: page,
            resultsPerPage: pageSize,
            listings: true,
            fields: ES_SYNC_FIELDS
          } as unknown as Parameters<typeof repliersListings.search>[0]))

          const listings = (result.listings || []) as Array<RplListingsSingle>

          if (listings.length === 0) {
            hasMore = false
            break
          }

          // Drop listings that fall inside the admin-configured exclude polygon.
          const kept = listings.filter((l) => {
            if (isListingExcluded(l, excludePolygon)) { totalExcluded++; return false }
            return true
          })

          const withBoard = kept.map((l) => ({ ...l, boardId }))
          const { indexed, skipped, unchanged } = await elasticsearchListingsService.bulkUpsert(withBoard)
          totalIndexed += indexed
          totalSkipped += skipped
          totalUnchanged += unchanged

          hasMore = page < result.numPages
          page++
          // Throttle between pages to avoid hitting the Repliers rate limit,
          // especially when other crons are firing simultaneously.
          if (hasMore) await new Promise((r) => setTimeout(r, 300))
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err)
          errors.push(`board ${boardId} price ${range.minPrice ?? 0}-${range.maxPrice ?? 'max'} page ${page}: ${msg}`)
          hasMore = false
        }
      }
    }
  }

  res.json({
    ok: true,
    indexed: totalIndexed,
    skipped: totalSkipped,
    unchanged: totalUnchanged,
    excluded: totalExcluded,
    boards: boardIds,
    mode: full ? 'full' : 'incremental',
    updatedSince: updatedOnMin ?? 'all',
    mapBounds: mapParam ? 'applied' : 'none',
    excludePolygon: excludePolygon ? 'applied' : 'none',
    durationMs: Date.now() - startedAt,
    errors: errors.length ? errors : undefined
  })

  void refreshListingSitemapEsCache(elasticsearchListingsService).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[cron/listings-sync] sitemap ES refresh failed:', msg)
  })
})

/**
 * `?recent=1` — every 15 minutes: newest Repliers changes first, stop at the
 * first listing older than the window. Keeps the ES results list current
 * without re-walking the day's ~24k updates.
 */
async function syncRecentListings(res: Response): Promise<void> {
  const startedAt = Date.now()
  const since = dayjs().subtract(RECENT_SYNC_WINDOW_MIN, 'minute')
  const boardIds = config.settings.defaults.boardId
  let indexed = 0
  let skipped = 0
  let unchanged = 0
  let excluded = 0
  const errors: string[] = []

  let mapParam: string | undefined
  let excludePolygon: [number, number][][] | null = null
  try {
    const searchArea = await adminSettingsService.getSearchAreaConfig()
    if (searchArea.bounds) mapParam = boundsToMapParam(searchArea.bounds)
    excludePolygon = searchArea.excludePolygon ?? null
  } catch {
    // Non-fatal, same as the hourly run.
  }
  await elasticsearchListingsService.ensureIndex()
  await elasticsearchListingsService.ensureSearchMappings()
  const esScopeParams: Record<string, unknown> = {}
  await applyClubCommunityScope(esScopeParams)

  for (const boardId of boardIds) {
    for (let page = 1; page <= RECENT_SYNC_MAX_PAGES; page++) {
      try {
        const result = await after429(() => repliersListings.search({
          boardId: [boardId],
          status: [RplStatus.A, RplStatus.U],
          // A date: the day before also covers a UTC/ET day boundary.
          minUpdatedOn: since.subtract(1, 'day').format('YYYY-MM-DD'),
          sortBy: 'updatedOnDesc',
          ...(mapParam ? { map: mapParam } : {}),
          ...esScopeParams,
          pageNum: page,
          resultsPerPage: 100,
          listings: true,
          fields: ES_SYNC_FIELDS,
        } as unknown as Parameters<typeof repliersListings.search>[0]))
        const listings = (result.listings || []) as Array<RplListingsSingle>
        const fresh = listings.filter((l) => {
          const updated = (l as { updatedOn?: string }).updatedOn
          return !updated || !dayjs(updated).isBefore(since)
        })
        const kept = fresh.filter((l) => {
          if (isListingExcluded(l, excludePolygon)) { excluded++; return false }
          return true
        })
        const out = await elasticsearchListingsService.bulkUpsert(kept.map((l) => ({ ...l, boardId })))
        indexed += out.indexed
        skipped += out.skipped
        unchanged += out.unchanged
        if (fresh.length < listings.length || page >= (result.numPages ?? 1)) break
        await new Promise((r) => setTimeout(r, 300))
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        errors.push(`board ${boardId} page ${page}: ${msg}`)
        break
      }
    }
  }

  res.json({
    ok: true,
    mode: 'recent',
    indexed,
    skipped,
    unchanged,
    excluded,
    updatedSince: since.toISOString(),
    durationMs: Date.now() - startedAt,
    errors: errors.length ? errors : undefined,
  })
}

/**
 * `?stale=1`: re-copy only the active docs an older copy wrote (docVersion
 * below the current one), 100 MLS numbers per Repliers call, instead of a
 * full copy. Active or off-market, each comes back with its current status.
 * One Repliers no longer has at all is deleted from ES; `&dry=1` reports
 * them (count + first 20) without deleting.
 */
async function syncStaleListings(res: Response, dry: boolean): Promise<void> {
  const startedAt = Date.now()
  await elasticsearchListingsService.ensureIndex()
  await elasticsearchListingsService.ensureSearchMappings()
  const stale = await elasticsearchListingsService.staleActiveListings()
  if (!stale) {
    res.status(503).json({ ok: false, error: 'elasticsearch_unavailable' })
    return
  }
  let indexed = 0
  let skipped = 0
  let notFound = 0
  let deleted = 0
  const notFoundSample: string[] = []
  const errors: string[] = []
  const byBoard = new Map<number, string[]>()
  for (const { mlsNumber, boardId } of stale) {
    byBoard.set(boardId, [...(byBoard.get(boardId) ?? []), mlsNumber])
  }
  for (const [boardId, mlsNumbers] of byBoard) {
    for (let i = 0; i < mlsNumbers.length; i += 100) {
      const batch = mlsNumbers.slice(i, i + 100)
      try {
        const result = await after429(() => repliersListings.search({
          boardId: [boardId],
          mlsNumber: batch,
          status: [RplStatus.A, RplStatus.U],
          resultsPerPage: 100,
          listings: true,
          fields: ES_SYNC_FIELDS,
        } as unknown as Parameters<typeof repliersListings.search>[0]))
        const listings = (result.listings || []) as Array<RplListingsSingle>
        // Not in Repliers as active or off-market = gone from the feed, the same
        // as a listing.deleted webhook, so drop it from ES. `dry=1` only counts.
        const found = new Set(listings.map((l) => l.mlsNumber))
        const missing = batch.filter((m) => !found.has(m))
        notFound += missing.length
        notFoundSample.push(...missing.slice(0, 20 - notFoundSample.length))
        if (!dry) deleted += await elasticsearchListingsService.deleteListings(missing, boardId)
        const out = await elasticsearchListingsService.bulkUpsert(listings.map((l) => ({ ...l, boardId })))
        indexed += out.indexed
        skipped += out.skipped
        await new Promise((r) => setTimeout(r, 300))
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        errors.push(`board ${boardId} batch ${i / 100 + 1}: ${msg}`)
      }
    }
  }
  res.json({
    ok: true,
    mode: 'stale',
    stale: stale.length,
    indexed,
    skipped,
    notFound,
    deleted,
    dry,
    notFoundSample,
    durationMs: Date.now() - startedAt,
    errors: errors.length ? errors : undefined,
  })
}

/**
 * GET /cron/listings-sync/status — active ES docs per docVersion. Search on
 * new fields needs 99% of active docs at the current version.
 */
router.get('/listings-sync/status', requireCronSecret, async (_req: Request, res: Response) => {
  try {
    const counts = await elasticsearchListingsService.activeDocVersions()
    if (!counts) return res.status(503).json({ ok: false, error: 'elasticsearch_unavailable' })
    res.json({ ok: true, ...counts })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ ok: false, error: msg })
  }
})

/**
 * POST /cron/listings-sitemap-es-refresh
 *
 * Rebuilds Redis chunks from Elasticsearch (PIT + search_after). Runs after
 * listings-sync or on its own schedule when only the sitemap cache is stale.
 */
router.post('/listings-sitemap-es-refresh', requireCronSecret, async (_req, res) => {
  const startedAt = Date.now()
  // The cache lives in Redis. Without it the full Elasticsearch walk stores
  // nothing (hourly, plus once per sitemap publish), and the website's
  // publish builds listing sitemaps from /listings/sitemap instead.
  if (!redisAvailable()) {
    res.json({ ok: true, skipped: 'Redis not configured' })
    return
  }
  try {
    const meta = await refreshListingSitemapEsCache(elasticsearchListingsService)
    res.json({ ok: true, ...meta, durationMs: Date.now() - startedAt })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ ok: false, error: msg })
  }
})

/**
 * POST /cron/listings-warm
 *
 * Pre-warms the Redis L1 cache for common city searches so Repliers is
 * never hit on the hot path. Runs hourly (see vercel.json) — runs for
 * roughly 1–3 minutes depending on the number of cities.
 *
 * Each warm-up request stores the result under the same key that
 * `listingsService.search()` uses, so subsequent user requests are Redis
 * hits even on a fresh Render instance.
 *
 * Auth: x-cron-secret: <CRON_SECRET>
 */
/**
 * POST /cron/club-stats-warm
 *
 * Pre-computes club market dashboards so live page views do not fan out to
 * Repliers. Runs sequentially to respect the shared rate limit.
 */
/**
 * POST /cron/city-stats-warm
 *
 * Pre-computes full city market dashboards (same path as GET /api/stats/city/*)
 * for active markets. Fills Keyv fresh + lastGood so cold page views serve stale
 * instead of fanning out to Repliers.
 */
router.post('/city-stats-warm', requireCronSecret, async (req: Request, res: Response) => {
  if (inFlightCronJobs.has('city-stats-warm')) {
    return res.status(409).json({ ok: false, error: 'city-stats-warm already running' })
  }
  inFlightCronJobs.add('city-stats-warm')
  // Detached: ~75 cities x 8 Repliers calls runs for minutes, past the
  // Vercel cron proxy's timeout. Respond now, keep warming.
  res.status(202).json({ ok: true, started: true, job: 'city-stats-warm' })
  try {
    const { warmCityMarketStats } = await import('../lib/warmCityMarketStats.js')
    const limit = Number(req.query.limit)
    const result = await warmCityMarketStats({
      limit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : undefined,
    })
    console.log(`[city-stats-warm] warmed=${result.warmed} errors=${result.errors} ms=${result.durationMs}`)
  } catch (err: unknown) {
    console.error('[city-stats-warm] failed:', err instanceof Error ? err.message : err)
  } finally {
    inFlightCronJobs.delete('city-stats-warm')
  }
})

/**
 * POST /cron/zip-stats-warm
 *
 * Warms ZIP-scoped active listing statistics (four-stat / PDP strip keys) in the
 * shared listings Redis cache.
 */
router.post('/zip-stats-warm', requireCronSecret, async (_req: Request, res: Response) => {
  const { warmZipListingStats } = await import('../lib/warmZipListingStats.js')
  const result = await warmZipListingStats()
  res.json({ ok: true, ...result })
})

router.post('/club-stats-warm', requireCronSecret, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  const clubs = await ClubModel.find({ status: 'published' })
    .select('name slug boundary excludeBoundary repliersFilters')
    .lean()
  const results: Array<{ slug: string; status: string; ms: number }> = []

  for (const club of clubs) {
    const t = Date.now()
    const scope = clubMarketStatsScope(club)
    if (!scope) {
      results.push({ slug: club.slug, status: 'skipped:no-scope', ms: Date.now() - t })
      continue
    }
    try {
      await statsService.clubStats(club)
      results.push({ slug: club.slug, status: 'warmed', ms: Date.now() - t })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      results.push({ slug: club.slug, status: `error:${msg.slice(0, 80)}`, ms: Date.now() - t })
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }

  res.json({
    ok: true,
    warmed: results.filter((r) => r.status === 'warmed').length,
    skipped: results.filter((r) => r.status.startsWith('skipped')).length,
    errors: results.filter((r) => r.status.startsWith('error')).length,
    durationMs: Date.now() - startedAt,
    results,
  })
})

/**
 * POST /cron/club-listings-warm
 *
 * Fills the 15-minute club listings cache (and its 6-hour last-good copy) so
 * a page view does not call Repliers. One club at a time.
 */
/**
 * POST /cron/auto-search
 * Refreshes "Homes picked for you" for leads who browsed in the last 48h.
 * Dry run unless AUTO_SEARCH_LIVE=1.
 */
router.post('/auto-search', requireCronSecret, async (_req: Request, res: Response) => {
  const { refreshRecentAutoSearches } = await import('../services/autoSearch.js')
  const result = await refreshRecentAutoSearches()
  res.json({ ok: true, ...result })
})

/**
 * POST /cron/admin-stats  body: { kind?: 'weekly' | 'monthly', send?: true }
 * Returns the admin stats email for the last full week or month. Sends it to
 * every admin user only with send: true.
 */
router.post('/admin-stats', requireCronSecret, async (req: Request, res: Response) => {
  const { sendAdminStatsReport } = await import('../services/adminStatsReport.js')
  const kind = req.body?.kind === 'monthly' ? 'monthly' : 'weekly'
  const result = await sendAdminStatsReport(kind, { dryRun: req.body?.send !== true })
  res.json({ ok: true, kind, ...result })
})

router.post('/club-listings-warm', requireCronSecret, async (_req: Request, res: Response) => {
  const { warmClubListings } = await import('../lib/warmClubListings.js')
  const result = await warmClubListings()
  res.json({ ok: true, ...result })
})

/**
 * POST /cron/seo-pages-sync
 *
 * Writes club + subdivision URL inventory counts to Elasticsearch `seo_pages`.
 * Drives index/noindex (with 30-day grace), sitemaps, and link modules (§4.2).
 *
 * Schedule nightly after club-listings-warm.
 */
router.post('/seo-pages-sync', requireCronSecret, async (_req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const result = await syncSeoPages(elasticsearchSeoPagesService)
    res.json({
      ok: true,
      durationMs: Date.now() - startedAt,
      ...result,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    res.status(500).json({ ok: false, error: msg })
  }
})

router.post('/listings-warm', requireCronSecret, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  const boardIds = config.settings.defaults.boardId

  // Standard active-sale filter used by most city pages.
  const baseParams = {
    listings: true,
    status: 'A',
    type: 'sale',
    resultsPerPage: 24,
    pageNum: 1,
    displayInternetEntireListing: 'Y',
    boardId: boardIds,
  }

  const results: Array<{ city: string; status: string; ms: number }> = []

  // Warm the top cities sequentially to avoid flooding Repliers (≤5 req/s).
  for (const city of activeCities.slice(0, 40)) {
    const t = Date.now()
    const params = { ...baseParams, city: [city.name] }
    try {
      // Check Redis first — skip if already warm.
      const existing = await getFromRedis(JSON.stringify(params))
      if (existing) {
        results.push({ city: city.name, status: 'already_warm', ms: Date.now() - t })
        continue
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await listingsService.search(params as any)
      results.push({ city: city.name, status: 'warmed', ms: Date.now() - t })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      results.push({ city: city.name, status: `error:${msg.slice(0, 80)}`, ms: Date.now() - t })
    }
  }

  res.json({
    ok: true,
    warmed: results.filter((r) => r.status === 'warmed').length,
    alreadyWarm: results.filter((r) => r.status === 'already_warm').length,
    errors: results.filter((r) => r.status.startsWith('error')).length,
    durationMs: Date.now() - startedAt,
    results,
  })
})

/**
 * POST /cron/city-counts-sync
 *
 * Seeds any missing City documents from the activeMarkets config and
 * refreshes each city's listing count from the Repliers API.
 *
 * Run daily via an external scheduler with header:
 *   x-cron-secret: <CRON_SECRET>
 *
 * Also safe to call manually to do an initial seed:
 *   curl -X POST http://localhost:4000/api/cron/city-counts-sync \
 *        -H "x-cron-secret: $CRON_SECRET"
 */
router.post('/city-counts-sync', requireCronSecret, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  const boardIds = config.settings.defaults.boardId
  const results: Array<{ city: string; count: number; seeded: boolean }> = []
  const errors: string[] = []

  // Honour the admin search-area config — only sync cities in the configured
  // counties. Falls back to the full hardcoded list when config is unavailable.
  let targetCities = activeCities
  try {
    const searchArea = await adminSettingsService.getSearchAreaConfig()
    const counties = searchArea.selectedCounties ?? []
    if (counties.length > 0) {
      targetCities = activeCities.filter((c) => countyIsSelected(c.county, counties))
    }
  } catch {
    // Non-fatal — use the full hardcoded list
  }

  for (const entry of targetCities) {
    const slug = slugify(entry.name)

    try {
      // Query Repliers for the current active listing count for this city.
      // Use resultsPerPage=1 with listings=false for a lightweight count-only call.
      const cityCountParams: Record<string, unknown> = {
        city: [entry.name],
        // One live count site-wide: Active + Coming Soon (never AUC/Pending,
        // never the broader legacy status=A bucket).
        standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
        type: [RplType.Sale],
        boardId: boardIds,
        listings: false,
        resultsPerPage: 1,
      }
      // Scope to club neighborhoods on the club tenant so city stats only
      // reflect club-community inventory.
      await applyClubCommunityScope(cityCountParams)
      const rplResult = await repliersListings.search(
        cityCountParams as unknown as Parameters<typeof repliersListings.search>[0],
        false,
      )

      const count: number = (rplResult as unknown as { count?: number }).count ?? 0

      // Upsert the City document — create with full metadata on first run,
      // update only the count fields on subsequent runs.
      const existing = await MlsCityModel.findOne({ slug })
      const seeded = !existing

      await MlsCityModel.findOneAndUpdate(
        { slug },
        {
          $set: {
            listingCount: count,
            listingCountUpdatedAt: new Date(),
          },
          $setOnInsert: {
            name: entry.name,
            slug,
            county: entry.county,
            state: 'Florida',
            lat: entry.lat,
            lng: entry.lng,
            featured: false,
            orderIndex: 0,
            status: 'published',
          },
        },
        { upsert: true, returnDocument: 'after' },
      )

      results.push({ city: entry.name, count, seeded })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push(`${entry.name}: ${msg}`)
    }
  }

  const totalListings = results.reduce((sum, r) => sum + r.count, 0)

  res.json({
    ok: true,
    citiesProcessed: results.length,
    citiesSeeded: results.filter((r) => r.seeded).length,
    totalListings,
    durationMs: Date.now() - startedAt,
    results,
    errors: errors.length ? errors : undefined,
  })
})

// Long-running syncs run detached: handler replies 202 immediately and the
// job finishes in-process, so callers (Vercel Cron proxies) never time out.
// This set prevents overlapping runs of the same job.
const inFlightCronJobs = new Set<string>()

/**
 * POST /cron/city-page-data-sync
 *
 * Comprehensive city data sync — extends city-counts-sync with:
 *   • Zip codes with active listings (stored in City.zipCodes)
 *   • Neighborhoods with active listing counts (stored in City.neighborhoods)
 *   • Per-subtype active listing counts (stored in City.subTypeCounts)
 *
 * This eliminates all runtime Repliers API calls on city SEO pages.
 * Every /aventura, /miami/condos, etc. page reads pre-calculated data
 * from MongoDB instead of querying Repliers per request.
 *
 * Expected runtime: ~5-10 min for ~75 cities × 24 subtypes.
 * Run once after deploy (pre-run script) and then daily via scheduler.
 *
 * curl -X POST http://localhost:4000/api/cron/city-page-data-sync \
 *      -H "x-cron-secret: $CRON_SECRET"
 */
router.post(
  '/city-page-data-sync',
  requireCronSecret,
  async (req: Request, res: Response) => {
    // Detached like the other long syncs: it runs 5+ min and the Vercel Cron
    // proxy times out at 300 s (504 on 2026-12-17), losing the result.
    if (inFlightCronJobs.has('city-page-data-sync')) {
      return res.status(409).json({ ok: false, error: 'city-page-data-sync already running' })
    }
    inFlightCronJobs.add('city-page-data-sync')
    res.status(202).json({ ok: true, started: true, job: 'city-page-data-sync' })
    try {
    const startedAt = Date.now()
    const boardIds = config.settings.defaults.boardId
    const results: Array<{
      city: string
      count: number
      zipCodes: number
      neighborhoods: number
      subTypeCounts: Record<string, number>
      subTypeMedianPrices: Record<string, number>
      seeded: boolean
    }> = []
    const errors: string[] = []

    // Honour the admin search-area config — only sync cities/counties that are
    // within the configured selectedCounties. Falls back to the full hardcoded
    // list when the config is unavailable.
    let targetCities = activeCities
    let targetCounties = activeCounties
    try {
      const searchArea = await adminSettingsService.getSearchAreaConfig()
      const counties = searchArea.selectedCounties ?? []
      if (counties.length > 0) {
        targetCities = activeCities.filter((c) => countyIsSelected(c.county, counties))
        targetCounties = activeCounties.filter((c) => countyIsSelected(c, counties))
      }
    } catch {
      // Non-fatal — use the full hardcoded lists
    }

    // Cities an admin added from the MLS list (Admin > Cities > Add a city)
    // sync with the built-in ones.
    try {
      const builtIn = new Set(activeCities.map((c) => slugify(c.name)))
      const added = await MlsCityModel.find({ addedByAdmin: true, status: 'published' })
        .select('name county lat lng')
        .lean()
      const countySet = new Set(targetCounties)
      for (const c of added) {
        if (builtIn.has(slugify(c.name)) || !countySet.has(c.county)) continue
        targetCities = [...targetCities, { name: c.name, county: c.county, lat: c.lat, lng: c.lng }]
      }
    } catch {
      // Non-fatal — built-in cities still sync
    }

    // Pre-fetch neighborhoods per county (one API call per county, not per city)
    const neighborhoodsByCity = new Map<string, string[]>()
    for (const county of targetCounties) {
      try {
        const countyMap = await fetchCountyNeighborhoodMap(county)
        for (const [city, hoods] of countyMap) {
          const existing = neighborhoodsByCity.get(city) ?? []
          neighborhoodsByCity.set(city, [...existing, ...hoods])
        }
      } catch {
        // Non-fatal — city pages will just have empty neighborhoods
      }
    }

    // Admin-edited niche list (built-in defaults + saved changes), enabled only.
    const niches = (await getNiches()).filter((n) => n.enabled)

    // A city that fails goes to the back of the queue for one more try after a
    // pause. On 2026-12-13, 27 of 70 cities had no City doc after the nightly
    // run (failures came in consecutive runs, Boca Raton among them), and a
    // city without a doc 404s its city page.
    const queue = targetCities.map((entry) => ({ entry, retry: false }))
    for (let q = 0; q < queue.length; q++) {
      const { entry, retry } = queue[q]
      if (retry && !queue[q - 1]?.retry) {
        await new Promise((resolve) => setTimeout(resolve, 30_000))
      }
      const slug = slugify(entry.name)

      try {
        // ── Build club-scope base params for this city ─────────────────────
        // On the club-communities-only tenant, all Repliers queries for this
        // city must be intersected with the allowed club neighborhoods so that
        // the stored listing counts only reflect club inventory.
        // Default type=sale so city totals / zip aggs exclude leases; rental
        // subtypes override via buildSubTypeFilters (type=lease).
        const cityBaseScope: Record<string, unknown> = {
          city: [mlsPlaceName(entry.name)],
          type: [RplType.Sale],
        }
        await applyClubCommunityScope(cityBaseScope)
        // One live count site-wide: Active + Coming Soon only.
        const activeCs = [RplStandardStatus.Active, RplStandardStatus.ComingSoon]

        // 1+2. Total count, zip codes and neighborhood counts in one aggregates call
        const zipResult = (await repliersListings.search(
          {
            ...cityBaseScope,
            standardStatus: activeCs,
            boardId: boardIds,
            listings: false,
            resultsPerPage: 1,
            aggregates: 'address.zip,address.neighborhood',
          } as unknown as Parameters<typeof repliersListings.search>[0],
          false,
        )) as unknown as {
          count?: number
          aggregates?: {
            'address.zip'?: Record<string, number>
            address?: { zip?: Record<string, number>; neighborhood?: Record<string, number> }
          }
        }
        const totalCount = zipResult.count ?? 0

        const zipAgg = zipResult.aggregates ?? {}
        const zipData =
          (zipAgg as Record<string, unknown>)['address.zip'] ??
          zipAgg.address?.zip ??
          {}
        const zipCodes = Object.keys(zipData as Record<string, number>)
          .filter((z) => /^\d{5}$/.test(z))
          .sort()
        const zipCounts = Object.fromEntries(
          zipCodes.map((z) => [z, Number((zipData as Record<string, number>)[z]) || 0]),
        )

        // Active counts per neighborhood, matched by name (case-insensitive).
        const hoodCounts = new Map(
          Object.entries(zipAgg.address?.neighborhood ?? {}).map(
            ([name, count]) => [name.toLowerCase(), Number(count) || 0] as const,
          ),
        )

        // 3. Neighborhoods from pre-fetched /locations data.
        // Repliers `/locations?type=neighborhood` often omits whole cities
        // (e.g. Parkland — communities never tagged with address.city=Parkland).
        // Fall back to admin-curated MLS subdivision groups for that city.
        const hoodNames =
          neighborhoodsByCity.get(mlsPlaceName(entry.name).toLowerCase()) ?? []
        let neighborhoods = hoodNames
          .map((name) => ({ name, activeCount: hoodCounts.get(name.toLowerCase()) ?? 0 }))
          .sort((a, b) => a.name.localeCompare(b.name))
        if (neighborhoods.length === 0) {
          try {
            const { groups } =
              await mlsSubdivisionCurationService.listPickerGroups([entry.name])
            neighborhoods = groups
              .map((g) => ({
                name: (g.label ?? '').trim(),
                activeCount: g.activeCount ?? 0,
              }))
              .filter((n) => n.name)
              .sort((a, b) => {
                if (b.activeCount !== a.activeCount) {
                  return b.activeCount - a.activeCount
                }
                return a.name.localeCompare(b.name)
              })
          } catch {
            // Non-fatal — city page will try the same fallback at render time
          }
        }

        // 4a. Share of active sale listings with Repliers photo scores (Miami
        // MLS yes, Beaches MLS no). Photo-score niches only count above
        // PHOTO_SCORE_MIN_COVERAGE; the site hides quality sort/filters
        // below 50% (web qualityScoresAvailable).
        let photoScoreCoverage: number | null = null
        // A failed count keeps last night's value instead of wiping it (a
        // 2026-12-17 run blanked Coral Springs, Pembroke Pines and Tamarac).
        let photoScoreCoverageFailed = false
        if (totalCount > 0) {
          try {
            const scored = (await repliersListings.search(
              {
                ...cityBaseScope,
                standardStatus: activeCs,
                boardId: boardIds,
                listings: false,
                resultsPerPage: 1,
                minQuality: 1,
              } as unknown as Parameters<typeof repliersListings.search>[0],
              false,
            )) as unknown as { count?: number }
            photoScoreCoverage = Math.round(((scored.count ?? 0) / totalCount) * 1000) / 1000
          } catch (covErr: unknown) {
            const msg = covErr instanceof Error ? covErr.message : String(covErr)
            errors.push(`${entry.name}/photo-score-coverage: ${msg}`)
            photoScoreCoverageFailed = true
          }
        }
        const photoScoresCovered = (photoScoreCoverage ?? 0) >= PHOTO_SCORE_MIN_COVERAGE

        // 4. Per-subtype counts and median prices
        const subTypeCounts: Record<string, number> = {}
        const subTypeMedianPrices: Record<string, number> = {}
        // A count that fails twice keeps last night's number. Dropping it made
        // the city page stop linking the type (Plantation had 198 single
        // family homes and 111 pool homes on 2026-12-17 but no stored count).
        const previous = await MlsCityModel.findOne({ slug })
          .select('subTypeCounts subTypeMedianPrices')
          .lean()
        for (const subType of niches) {
          if (!photoScoresCovered && usesPhotoScores(subType)) continue
          for (let attempt = 1; attempt <= 2; attempt++) try {
            const filters = buildSubTypeFilters(subType)
            // buildSubTypeFilters supplies type (sale/lease) + style etc. —
            // spread last so rental/land subtypes override the sale base scope.
            // Never mix standardStatus with lastStatus (foreclosures) — that
            // subtype keeps the legacy status=A + lastStatus combo.
            const statusScope = filters['lastStatus']
              ? { status: [RplStatus.A] }
              : { standardStatus: activeCs }
            const stResult = (await repliersListings.search(
              {
                ...cityBaseScope,
                ...statusScope,
                boardId: boardIds,
                listings: false,
                resultsPerPage: 1,
                statistics: 'med-listPrice',
                ...filters,
              } as unknown as Parameters<typeof repliersListings.search>[0],
              false,
            )) as unknown as { count?: number; statistics?: { listPrice?: { med?: number } } }
            const stCount = stResult.count ?? 0
            if (stCount > 0) {
              subTypeCounts[subType.slug] = stCount
              const med = stResult.statistics?.listPrice?.med
              if (med) subTypeMedianPrices[subType.slug] = med
            }
            break
          } catch (stErr: unknown) {
            if (attempt === 1) {
              await new Promise((resolve) => setTimeout(resolve, 3_000))
              continue
            }
            const msg = stErr instanceof Error ? stErr.message : String(stErr)
            errors.push(`${entry.name}/${subType.slug}: ${msg}`)
            const lastCount = previous?.subTypeCounts?.[subType.slug]
            if (lastCount) subTypeCounts[subType.slug] = lastCount
            const lastMedian = previous?.subTypeMedianPrices?.[subType.slug]
            if (lastMedian) subTypeMedianPrices[subType.slug] = lastMedian
          }
        }

        // 5. "What updated kitchens / bathrooms are worth": sold single-family
        // $/sq ft, room rated Excellent vs Average or lower, within size bands.
        // One unbanded call per room first; the 8 banded calls are skipped when
        // the city has too few rated sales (Beaches MLS cities today).
        const roomPremiums: { kitchen?: IRoomPremium; bathroom?: IRoomPremium } = {}
        try {
          const soldPpsf = async (
            param: string,
            values: readonly string[],
            band?: readonly [number, number],
          ) =>
            ppsfGroupFrom(
              (await repliersListings.search(
                {
                  ...cityBaseScope,
                  standardStatus: [RplStandardStatus.Closed],
                  minSoldDate: dayjs().subtract(12, 'month').format('YYYY-MM-DD'),
                  style: ['Single Family Residence'],
                  [param]: [...values],
                  ...(band?.[0] ? { minSqft: band[0] } : {}),
                  ...(band?.[1] ? { maxSqft: band[1] } : {}),
                  boardId: boardIds,
                  listings: false,
                  resultsPerPage: 1,
                  statistics: 'med-priceSqft',
                } as unknown as Parameters<typeof repliersListings.search>[0],
                false,
              )) as unknown as Parameters<typeof ppsfGroupFrom>[0],
            )
          for (const { room, param } of ROOM_PREMIUM_ROOMS) {
            const all = await soldPpsf(param, ROOM_UPDATED)
            if ((all.count ?? 0) < ROOM_PREMIUM_MIN_SALES) continue
            const bands = []
            for (const band of SQFT_BANDS) {
              bands.push({
                updated: await soldPpsf(param, ROOM_UPDATED, band),
                other: await soldPpsf(param, ROOM_OTHER, band),
              })
            }
            const premium = buildRoomPremium(bands)
            if (premium) roomPremiums[room] = premium
          }
        } catch (rpErr: unknown) {
          const msg = rpErr instanceof Error ? rpErr.message : String(rpErr)
          errors.push(`${entry.name}/room-premiums: ${msg}`)
        }

        // 6. Upsert City document
        const existing = await MlsCityModel.findOne({ slug })
        const seeded = !existing

        await MlsCityModel.findOneAndUpdate(
          { slug },
          {
            $set: {
              listingCount: totalCount,
              listingCountUpdatedAt: new Date(),
              zipCodes,
              zipCounts,
              neighborhoods,
              subTypeCounts,
              subTypeMedianPrices,
              roomPremiums: Object.keys(roomPremiums).length ? roomPremiums : null,
              ...(!photoScoreCoverageFailed && { photoScoreCoverage }),
              pageDataUpdatedAt: new Date(),
            },
            // Replaced by roomPremiums (size-matched, kitchen + bathroom).
            $unset: { kitchenPremium: 1 },
            $setOnInsert: {
              name: entry.name,
              slug,
              county: entry.county,
              state: 'Florida',
              lat: entry.lat,
              lng: entry.lng,
              featured: false,
              orderIndex: 0,
              status: 'published',
            },
          },
          { upsert: true, returnDocument: 'after' },
        )

        results.push({
          city: entry.name,
          count: totalCount,
          zipCodes: zipCodes.length,
          neighborhoods: neighborhoods.length,
          subTypeCounts,
          subTypeMedianPrices,
          seeded,
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        if (!retry) {
          queue.push({ entry, retry: true })
          continue
        }
        errors.push(`${entry.name}: ${msg}`)
      }
    }
    if (errors.length) console.error('[city-page-data-sync] failed cities:', errors)

    const totalListings = results.reduce((sum, r) => sum + r.count, 0)

    console.log('[cron] city-page-data-sync done', JSON.stringify({
      citiesProcessed: results.length,
      citiesSeeded: results.filter((r) => r.seeded).length,
      totalListings,
      durationMs: Date.now() - startedAt,
      errors: errors.length ? errors : undefined,
    }))
    } catch (err) {
      console.error('[cron] city-page-data-sync failed', err)
    } finally {
      inFlightCronJobs.delete('city-page-data-sync')
    }
  },
)

/**
 * POST /cron/sold-listing-index[?months=N]
 *
 * Fills the stored sold-homes index behind the sold sitemap: the last 14
 * days once a day, then N older months (default 4) back to 2016. Also runs
 * hourly in-process (lib/inProcessCrons.ts); this route is for a manual
 * kick. Replies 202 and keeps working.
 */
router.post('/sold-listing-index', requireCronSecret, (req: Request, res: Response) => {
  const months = Math.min(240, Math.max(0, parseInt(String(req.query['months'] ?? ''), 10) || 4))
  res.status(202).json({ ok: true, started: true, job: 'sold-listing-index', months })
  runSoldListingIndexSync({ months })
    .then((result) => console.log('[cron] sold-listing-index done', JSON.stringify(result)))
    .catch((err) => console.error('[cron] sold-listing-index failed', err))
})

/**
 * POST /cron/neighborhood-pages-sync
 *
 * Groups new MLS neighborhood spellings into suggested pages and refreshes
 * homes-for-sale and 12-month sold stats. Also runs nightly in-process.
 */
router.post('/neighborhood-pages-sync', requireCronSecret, (_req: Request, res: Response) => {
  res.status(202).json({ ok: true, started: true, job: 'neighborhood-pages-sync' })
  syncAllNeighborhoodPages()
    .then((result) => console.log('[cron] neighborhood-pages-sync done', JSON.stringify(result)))
    .catch((err) => console.error('[cron] neighborhood-pages-sync failed', err))
})

/**
 * POST /cron/zip-profiles-sync[?hazards=1]
 *
 * Refreshes the ZIP code hub's market numbers (nightly in-process). With
 * hazards=1 it also redoes each ZIP's flood share (weekly in-process).
 */
router.post('/zip-profiles-sync', requireCronSecret, (req: Request, res: Response) => {
  const hazards = req.query['hazards'] === '1'
  res.status(202).json({ ok: true, started: true, job: 'zip-profiles-sync', hazards })
  syncZipProfiles({ hazards })
    .then((result) => console.log('[cron] zip-profiles-sync done', JSON.stringify(result)))
    .catch((err) => console.error('[cron] zip-profiles-sync failed', err))
})


/**
 * POST /cron/neighborhood-stats-sync
 *
 * For every neighborhood stored on every City document, fetches a lightweight
 * combined stats + sample-listings response from Repliers and writes the
 * computed stats (price range, avg $/sqft, sqft range, avg HOA, bed range)
 * back into City.neighborhoods[].stats.
 *
 * This eliminates all runtime Repliers calls for the T18 community intro
 * paragraph — the frontend reads pre-synced stats from MongoDB, falling back
 * to a live unstable_cache call only on the first load before this has run.
 *
 * Runtime: ~5-10 min for ~75 cities × ~20 active neighborhoods each.
 * Recommended schedule: weekly (separate from the nightly city-page-data-sync).
 *
 * curl -X POST http://localhost:4000/api/cron/neighborhood-stats-sync \
 *      -H "x-cron-secret: $CRON_SECRET"
 */
router.post(
  '/neighborhood-stats-sync',
  requireCronSecret,
  async (req: Request, res: Response) => {
    if (inFlightCronJobs.has('neighborhood-stats-sync')) {
      return res.status(409).json({ ok: false, error: 'neighborhood-stats-sync already running' })
    }
    inFlightCronJobs.add('neighborhood-stats-sync')
    // Detached: respond now, keep working after the response is sent.
    res.status(202).json({ ok: true, started: true, job: 'neighborhood-stats-sync' })

    try {
    const startedAt = Date.now()
    const boardIds = config.settings.defaults.boardId
    const CONCURRENCY = 5

    const [cities, allClubs] = await Promise.all([
      MlsCityModel.find({ status: 'published' }).lean(),
      ClubModel.find({ status: 'published' }).select('name tier repliersFilters').lean(),
    ])
    let totalNeighborhoods = 0
    let totalWithListings = 0
    const errors: string[] = []

    for (const city of cities) {
      const neighborhoods: ICityNeighborhood[] = city.neighborhoods ?? []
      if (neighborhoods.length === 0) continue

      const updated: ICityNeighborhood[] = []

      for (let i = 0; i < neighborhoods.length; i += CONCURRENCY) {
        const chunk = neighborhoods.slice(i, i + CONCURRENCY)

        const results = await Promise.all(
          chunk.map(async (hood): Promise<ICityNeighborhood> => {
            // Resolve club tier by name match (case-insensitive).
            // Andy sets tier on the Club document via admin; this sync propagates it.
            const matchingClub = allClubs.find(
              (c) =>
                c.name.toLowerCase() === hood.name.toLowerCase() &&
                (
                  (c.repliersFilters as any)?.city?.some(
                    (cc: string) => cc.toLowerCase() === city.name.toLowerCase(),
                  ) ?? false
                ),
            )
            const clubTier = (matchingClub?.tier as 1 | 2 | null | undefined) ?? null

            try {
              const rpl = (await repliersListings.search(
                {
                  city: [city.name],
                  neighborhood: [hood.name],
                  status: [RplStatus.A],
                  boardId: boardIds,
                  listings: true,
                  resultsPerPage: 20,
                  statistics: 'min-listPrice,max-listPrice,med-listPrice,avg-priceSqft',
                  fields: 'details.sqft,details.numBedrooms,details.numBathrooms,condominium.maintenance,condominium.fees,raw.AssociationFeeFrequency',
                } as unknown as Parameters<typeof repliersListings.search>[0],
                false,
              )) as unknown as {
                count?: number
                listings?: Array<{
                  details?: { sqft?: string; numBedrooms?: string; numBathrooms?: string }
                  condominium?: { maintenance?: string; fees?: { maintenance?: string } }
                  mlsExtras?: { AssociationFeeFrequency?: string }
                  raw?: { AssociationFeeFrequency?: string }
                }>
                statistics?: {
                  listPrice?: { min?: number; max?: number; med?: number }
                  sqft?: { avgPriceLow?: number; avgPriceHigh?: number }
                }
              }

              const activeCount = rpl.count ?? 0
              if (activeCount === 0) return { name: hood.name, activeCount: 0, clubTier }

              totalWithListings++

              const lp = rpl.statistics?.listPrice ?? {}
              const psfAvg = rpl.statistics?.sqft?.avgPriceLow ?? undefined

              const listings = rpl.listings ?? []
              const sqfts = listings
                .map((l) => (l.details?.sqft ? parseFloat(l.details.sqft) : null))
                .filter((n): n is number => n !== null && n > 100)
              const beds = listings
                .map((l) => (l.details?.numBedrooms ? parseInt(l.details.numBedrooms) : null))
                .filter((n): n is number => n !== null && n > 0)
              const hoas = listings
                .map((l) => {
                  const raw = l.condominium?.fees?.maintenance ?? l.condominium?.maintenance
                  const amount = raw ? parseFloat(String(raw)) : NaN
                  if (!Number.isFinite(amount) || amount <= 0) return null
                  const frequency =
                    l.mlsExtras?.AssociationFeeFrequency ??
                    l.raw?.AssociationFeeFrequency ??
                    null
                  const monthly = hoaToMonthly(amount, frequency)
                  return monthly > 0 && monthly < 10000 ? monthly : null
                })
                .filter((n): n is number => n !== null)

              const stats: ICityNeighborhoodStats = {
                activeCount,
                minPrice:        lp.min        ?? undefined,
                maxPrice:        lp.max        ?? undefined,
                medianPrice:     lp.med        ?? undefined,
                avgPricePerSqft: psfAvg        ?? undefined,
                minSqft:  sqfts.length > 0 ? Math.min(...sqfts) : undefined,
                maxSqft:  sqfts.length > 0 ? Math.max(...sqfts) : undefined,
                minBeds:  beds.length  > 0 ? Math.min(...beds)  : undefined,
                maxBeds:  beds.length  > 0 ? Math.max(...beds)  : undefined,
                avgHoa:   hoas.length  > 0
                  ? hoas.reduce((a, b) => a + b, 0) / hoas.length
                  : undefined,
                statsUpdatedAt: new Date(),
              }

              return { name: hood.name, activeCount, clubTier, stats }
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err)
              errors.push(`${city.name}/${hood.name}: ${msg}`)
              return { name: hood.name, activeCount: hood.activeCount, clubTier }
            }
          }),
        )

        updated.push(...results)
        totalNeighborhoods += chunk.length
      }

      try {
        await MlsCityModel.findByIdAndUpdate(city._id, {
          $set: { neighborhoods: updated },
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        errors.push(`save ${city.name}: ${msg}`)
      }
    }

    console.log('[neighborhood-stats-sync] completed', {
      citiesProcessed: cities.length,
      neighborhoodsProcessed: totalNeighborhoods,
      neighborhoodsWithListings: totalWithListings,
      durationMs: Date.now() - startedAt,
      errors: errors.length ? errors : undefined,
    })
    } catch (err: unknown) {
      console.error('[neighborhood-stats-sync] failed:', err instanceof Error ? err.message : err)
    } finally {
      inFlightCronJobs.delete('neighborhood-stats-sync')
    }
  },
)

// ── Market Stats helpers ──────────────────────────────────────────────────────

function computeTrend(entries: IMarketTimelineEntry[]): { direction: 'up' | 'down' | 'flat'; percentage: number } {
  // Drop the current calendar month so a partial month doesn't drag down the
  // "recent" average and produce misleading trend signals.
  const currentMonth = dayjs().format('YYYY-MM')
  const complete = entries.filter((e) => e.date < currentMonth)

  if (complete.length < 2) return { direction: 'flat', percentage: 0 }
  const recent  = complete.slice(-3)
  const earlier = complete.slice(0, 3)
  const recentAvg  = recent.reduce((s, d) => s + d.avgSoldPrice, 0)  / recent.length
  const earlierAvg = earlier.reduce((s, d) => s + d.avgSoldPrice, 0) / earlier.length
  if (earlierAvg === 0) return { direction: 'flat', percentage: 0 }
  const pct = ((recentAvg - earlierAvg) / earlierAvg) * 100
  const rounded = Math.round(pct * 10) / 10
  return {
    direction: rounded > 0.5 ? 'up' : rounded < -0.5 ? 'down' : 'flat',
    percentage: Math.abs(rounded),
  }
}

/**
 * POST /cron/market-stats-sync
 *
 * For every active city, fetches two Repliers statistics queries:
 *   1. Active listings — avg/med list price + active count
 *   2. Sold listings timeline (24 months) — monthly avg/med sold price + avg DOM
 *
 * Computed trend direction + percentage are also stored.
 * Upserts a CityMarketStats document per city in MongoDB.
 *
 * Expected runtime: ~2-5 min for ~75 cities (2 API calls each, throttled).
 * Recommended schedule: nightly (separate from city-page-data-sync).
 *
 * curl -X POST http://localhost:8080/api/cron/market-stats-sync \
 *      -H "x-cron-secret: $CRON_SECRET"
 */
router.post(
  '/market-stats-sync',
  requireCronSecret,
  async (req: Request, res: Response) => {
    if (inFlightCronJobs.has('market-stats-sync')) {
      return res.status(409).json({ ok: false, error: 'market-stats-sync already running' })
    }
    inFlightCronJobs.add('market-stats-sync')
    // Detached: respond now, keep working after the response is sent.
    res.status(202).json({ ok: true, started: true, job: 'market-stats-sync' })

    try {
    const startedAt  = Date.now()
    const boardIds   = config.settings.defaults.boardId
    const MONTHS     = 24
    const minSoldDate = dayjs().subtract(MONTHS, 'month').format('YYYY-MM-DD')

    const results: Array<{
      city: string
      activeCount: number
      avgListPrice: number
      medListPrice: number
      timelineMonths: number
      trendDirection: string
    }> = []
    const errors: string[] = []

    for (const entry of activeCities) {
      const citySlug = slugify(entry.name)

      try {
        // ── 1. Active listings snapshot ───────────────────────────────────────
        const activeResult = (await repliersListings.search(
          {
            city: [entry.name],
            status: [RplStatus.A],
            boardId: boardIds,
            listings: false,
            resultsPerPage: 1,
            statistics: 'avg-listPrice,med-listPrice',
          } as unknown as Parameters<typeof repliersListings.search>[0],
          false,
        )) as unknown as {
          count?: number
          statistics?: {
            listPrice?: { avg?: number; med?: number }
          }
        }

        const activeListingCount = activeResult.count ?? 0
        const avgListPrice = activeResult.statistics?.listPrice?.avg ?? 0
        const medListPrice = activeResult.statistics?.listPrice?.med ?? 0

        // ── 2. Sold timeline (last 24 months) ─────────────────────────────────
        const soldResult = (await repliersListings.search(
          {
            city: [entry.name],
            status: [RplStatus.U],
            lastStatus: 'Sld',
            minSoldDate,
            boardId: boardIds,
            listings: false,
            resultsPerPage: 1,
            statistics: 'grp-mth,med-soldPrice,avg-soldPrice,avg-daysOnMarket',
          } as unknown as Parameters<typeof repliersListings.search>[0],
          false,
        )) as unknown as {
          statistics?: {
            soldPrice?: {
              mth?: Record<string, { soldPrice?: { avg?: number; med?: number; count?: number } }>
            }
            daysOnMarket?: { avg?: number }
          }
        }

        const mth = soldResult.statistics?.soldPrice?.mth ?? {}
        const timeline: IMarketTimelineEntry[] = Object.entries(mth)
          .map(([date, bucket]) => {
            const sp = bucket?.soldPrice ?? (bucket as unknown as { avg?: number; med?: number; count?: number })
            return {
              date,
              avgSoldPrice: sp?.avg ?? 0,
              medSoldPrice: sp?.med ?? sp?.avg ?? 0,
              count:        sp?.count ?? 0,
            }
          })
          .filter((e) => e.avgSoldPrice > 0)
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-MONTHS)

        const avgDaysOnMarket = soldResult.statistics?.daysOnMarket?.avg ?? 0
        const { direction: trendDirection, percentage: trendPercentage } = computeTrend(timeline)

        // ── 3. Upsert CityMarketStats document ────────────────────────────────
        await CityMarketStatsModel.findOneAndUpdate(
          { citySlug },
          {
            $set: {
              city: entry.name,
              citySlug,
              county: entry.county,
              avgListPrice,
              medListPrice,
              activeListingCount,
              timeline,
              trendDirection,
              trendPercentage,
              avgDaysOnMarket,
              syncedAt: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' },
        )

        results.push({
          city: entry.name,
          activeCount: activeListingCount,
          avgListPrice,
          medListPrice,
          timelineMonths: timeline.length,
          trendDirection,
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        errors.push(`${entry.name}: ${msg}`)
      }
    }

    console.log('[market-stats-sync] completed', {
      citiesProcessed: results.length,
      durationMs: Date.now() - startedAt,
      results,
      errors: errors.length ? errors : undefined,
    })
    } catch (err: unknown) {
      console.error('[market-stats-sync] failed:', err instanceof Error ? err.message : err)
    } finally {
      inFlightCronJobs.delete('market-stats-sync')
    }
  },
)

// ── Community alias helpers ────────────────────────────────────────────────

/**
 * Slugify a neighborhood name the same way the frontend does.
 * "Country Isles Sec 2" → "country-isles-sec-2"
 */
function communitySlugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
}

/**
 * STRIP rules — remove trailing phase/section/unit qualifiers (with optional
 * number or roman numeral) from a neighborhood name.
 *
 * Applied repeatedly until the name is stable.
 *
 * Examples:
 *   "Boca West Ph 1"       → "Boca West"
 *   "Country Isles Sec 2"  → "Country Isles"
 *   "Palm Beach Unit 3A"   → "Palm Beach"
 *   "Royal Palm Bldg 5"    → "Royal Palm"
 */
const STRIP_PATTERNS: Array<{ re: RegExp; type: MergeType }> = [
  { re: /\s+ph(?:ase)?\s*[\d\w]*\s*$/i,  type: 'strip-phase'   },
  { re: /\s+sec(?:tion)?\s*[\d\w]*\s*$/i, type: 'strip-section' },
  { re: /\s+unit\s*[\d\w]*\s*$/i,          type: 'strip-unit'    },
  { re: /\s+bldg\s*[\d\w]*\s*$/i,          type: 'strip-unit'    },
  { re: /\s+#\s*[\d\w]+\s*$/i,             type: 'strip-unit'    },
]

function stripSuffixes(name: string): { stripped: string; type: MergeType | null } {
  let current = name.trim()
  let appliedType: MergeType | null = null

  let changed = true
  while (changed) {
    changed = false
    for (const { re, type } of STRIP_PATTERNS) {
      const next = current.replace(re, '')
      if (next !== current && next.length > 0) {
        current  = next.trim()
        appliedType = appliedType ?? type
        changed  = true
        break
      }
    }
  }

  return { stripped: current, type: appliedType }
}

/**
 * EXPAND rules — replace common abbreviations with their full word.
 *
 * Examples:
 *   "Weston Hts"   → "Weston Heights"
 *   "Coral Mnr"    → "Coral Manor"
 *   "Tamarac Est"  → "Tamarac Estates"
 *   "Palm Gdns"    → "Palm Gardens"
 *   "River Vly"    → "River Valley"
 */
const EXPAND_RULES: Array<[RegExp, string]> = [
  [/\bHts\b/g,  'Heights'],
  [/\bMnr\b/g,  'Manor'  ],
  [/\bEst\b/g,  'Estates'],
  [/\bGdns\b/g, 'Gardens'],
  [/\bVly\b/g,  'Valley' ],
  [/\bAcrs\b/g, 'Acres'  ],
  [/\bCtr\b/g,  'Center' ],
]

function expandAbbreviations(name: string): { expanded: string; changed: boolean } {
  let current = name
  let changed = false
  for (const [re, replacement] of EXPAND_RULES) {
    const next = current.replace(re, replacement)
    if (next !== current) { current = next; changed = true }
  }
  return { expanded: current, changed }
}

/**
 * Determine the canonical key for a given neighborhood name by:
 *   1. Stripping trailing phase/section/unit qualifiers
 *   2. Expanding common abbreviations
 *
 * Returns the transformed display name and the MergeType.
 */
function computeCanonicalKey(name: string): {
  canonicalName: string
  mergeType: MergeType | null
} {
  const { stripped, type: stripType } = stripSuffixes(name)
  const { expanded, changed: didExpand } = expandAbbreviations(stripped)

  let mergeType: MergeType | null = null
  if (stripType && didExpand)  mergeType = 'strip-then-expand'
  else if (stripType)           mergeType = stripType
  else if (didExpand)           mergeType = 'expand-abbreviation'

  return { canonicalName: expanded.trim(), mergeType }
}

/**
 * POST /cron/community-alias-sync
 *
 * For every published City, groups its neighborhoods by their canonical key
 * (strip suffixes + expand abbreviations). Any group with 2+ members generates
 * CommunityAlias records pointing to the member with the highest listing count.
 *
 * Existing "approved" and "rejected" records are never downgraded — only
 * "pending" records are refreshed with updated listing counts.
 *
 * Expected runtime: fast (<5 s) — pure in-process transformation of pre-synced
 * City.neighborhoods data. No Repliers API calls needed.
 *
 * curl -X POST http://localhost:4000/api/cron/community-alias-sync \
 *      -H "x-cron-secret: $CRON_SECRET"
 */
router.post(
  '/community-alias-sync',
  requireCronSecret,
  async (_req: Request, res: Response) => {
    const startedAt = Date.now()
    const now = new Date()

    const cities = await MlsCityModel.find({ status: 'published' })
      .select('_id name slug neighborhoods')
      .lean()

    let created  = 0
    let updated  = 0
    let skipped  = 0
    const errors: string[] = []

    for (const city of cities) {
      const hoods = (city.neighborhoods ?? []) as Array<{
        name: string
        activeCount: number
      }>
      if (hoods.length === 0) continue

      // Build canonical-key → [member, ...] groups
      const groups = new Map<
        string,
        Array<{ name: string; listingCount: number; mergeType: MergeType }>
      >()

      for (const hood of hoods) {
        const { canonicalName, mergeType } = computeCanonicalKey(hood.name)
        if (!mergeType) continue  // name is already canonical — skip

        const key = communitySlugify(canonicalName)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push({
          name: hood.name,
          listingCount: hood.activeCount ?? 0,
          mergeType,
        })

        // Also add the canonical itself if it appears as a neighborhood, so we
        // can correctly elect the canonical among all members.
        const canonicalHood = hoods.find(
          (h) => communitySlugify(h.name) === key,
        )
        if (canonicalHood) {
          const existing = groups.get(key)!
          if (!existing.find((m) => communitySlugify(m.name) === key)) {
            existing.push({ name: canonicalHood.name, listingCount: canonicalHood.activeCount ?? 0, mergeType })
          }
        }
      }

      for (const [canonicalKey, members] of groups) {
        // Deduplicate members list by slug
        const seen = new Set<string>()
        const deduped = members.filter((m) => {
          const s = communitySlugify(m.name)
          if (seen.has(s)) return false
          seen.add(s)
          return true
        })

        if (deduped.length < 2) {
          // Need at least one variant + one canonical to create an alias
          // Check: is there a canonical form that already exists as a separate entry?
          const firstMember = deduped[0]
          if (!firstMember) continue
          const canonicalExists = hoods.some(
            (h) => communitySlugify(h.name) === canonicalKey && communitySlugify(h.name) !== communitySlugify(firstMember.name),
          )
          if (!canonicalExists) { skipped++; continue }
        }

        // Elect canonical = member with the highest listing count whose slug
        // matches the canonical key, otherwise the highest-count member overall.
        const canonicalMember =
          deduped.find((m) => communitySlugify(m.name) === canonicalKey) ??
          deduped.reduce((a, b) => (b.listingCount > a.listingCount ? b : a))

        const canonicalName = canonicalMember.name
        const canonicalSlug = communitySlugify(canonicalName)
        const canonicalListingCount = canonicalMember.listingCount

        // Create/update an alias for every non-canonical member
        for (const variant of deduped) {
          const variantSlug = communitySlugify(variant.name)
          if (variantSlug === canonicalSlug) continue  // skip the canonical itself

          try {
            const existing = await CommunityAliasModel.findOne({
              citySlug: city.slug,
              variantSlug,
            })

            if (existing) {
              if (existing.status !== 'pending') {
                // Respect admin decisions — only refresh listing counts
                await CommunityAliasModel.findByIdAndUpdate(existing._id, {
                  $set: {
                    variantListingCount:   variant.listingCount,
                    canonicalListingCount,
                    autoDetectedAt: now,
                  },
                })
                skipped++
              } else {
                // Refresh pending record (canonical may have changed)
                await CommunityAliasModel.findByIdAndUpdate(existing._id, {
                  $set: {
                    canonicalName,
                    canonicalSlug,
                    canonicalListingCount,
                    variantListingCount:   variant.listingCount,
                    mergeType: variant.mergeType,
                    autoDetectedAt: now,
                  },
                })
                updated++
              }
            } else {
              await CommunityAliasModel.create({
                cityId:   city._id,
                citySlug: city.slug,
                cityName: city.name,
                variantName:           variant.name,
                variantSlug,
                variantListingCount:   variant.listingCount,
                canonicalName,
                canonicalSlug,
                canonicalListingCount,
                mergeType: variant.mergeType,
                status: 'pending',
                autoDetectedAt: now,
              })
              created++
            }
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            errors.push(`${city.slug}/${variant.name}: ${msg}`)
          }
        }
      }
    }

    res.json({
      ok: true,
      citiesProcessed: cities.length,
      created,
      updated,
      skipped,
      durationMs: Date.now() - startedAt,
      errors: errors.length ? errors : undefined,
    })
  },
)

/**
 * POST /cron/webhook-events
 *
 * Drains the Repliers webhook event queue: picks up events with
 * status='received', dispatches them (listing alerts etc.), and marks each
 * as 'processed', 'skipped', or 'failed'.
 *
 * Run every minute via an external scheduler with:
 *   x-cron-secret: <CRON_SECRET>
 *
 * Idempotent — safe to call concurrently (events are claimed atomically).
 *
 * Optional body: { batchSize?: number }  (default 50, max 200)
 */
router.post(
  '/webhook-events',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const startedAt = Date.now()
    const rawBatch = Number((req.body as Record<string, unknown>)?.['batchSize'] ?? 50)
    const batchSize = Math.min(Math.max(1, rawBatch), 200)

    const result = await listingAlertsService.processWebhookEvents(batchSize)

    res.json({
      ok: true,
      batchSize,
      ...result,
      durationMs: Date.now() - startedAt,
    })
  },
)

/**
 * POST /cron/crm-saved-search-email
 *
 * Called by the Next.js SureSend CRM widget after creating a Repliers search.
 * Sends the lead an email (SendGrid) with a magic-link CTA + matching listings.
 *
 * Auth: x-cron-secret: <CRON_SECRET>
 *
 * Body: {
 *   email, firstName?, lastName?, fullName?, phone?,
 *   repliersClientId, searchId, searchName, listings?: CrmListingPreview[]
 * }
 */
router.post(
  '/crm-saved-search-email',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>
    const email = typeof body['email'] === 'string' ? body['email'].trim() : ''
    const repliersClientId = Number(body['repliersClientId'] || 0)
    const searchId = Number(body['searchId'] || 0)
    const searchName =
      typeof body['searchName'] === 'string' ? body['searchName'].trim() : ''

    if (!email || !repliersClientId || !searchId || !searchName) {
      res.status(400).json({
        error:
          'email, repliersClientId, searchId, and searchName are required',
      })
      return
    }

    const result = await crmSavedSearchEmailService.notify({
      email,
      firstName:
        typeof body['firstName'] === 'string' ? body['firstName'] : undefined,
      lastName:
        typeof body['lastName'] === 'string' ? body['lastName'] : undefined,
      fullName:
        typeof body['fullName'] === 'string' ? body['fullName'] : undefined,
      phone: typeof body['phone'] === 'string' ? body['phone'] : undefined,
      repliersClientId,
      searchId,
      searchName,
      listings: Array.isArray(body['listings'])
        ? (body['listings'] as Parameters<
            typeof crmSavedSearchEmailService.notify
          >[0]['listings'])
        : undefined,
    })

    res.json({ ok: true, ...result })
  },
)

/**
 * POST /cron/crm-saved-search-batch
 *
 * Create a site-batch CRM saved search when Repliers' 100-match cap would
 * reject the criteria. Snapshots matching MLS numbers and emails the first 100.
 *
 * Auth: x-cron-secret
 */
router.post(
  '/crm-saved-search-batch',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>
    const email = typeof body['email'] === 'string' ? body['email'].trim() : ''
    const repliersClientId = Number(body['repliersClientId'] || 0)
    const searchName =
      typeof body['searchName'] === 'string' ? body['searchName'].trim() : ''
    const filters =
      body['filters'] && typeof body['filters'] === 'object'
        ? (body['filters'] as Record<string, unknown>)
        : null

    if (!email || !repliersClientId || !searchName || !filters) {
      res.status(400).json({
        error:
          'email, repliersClientId, searchName, and filters are required',
      })
      return
    }

    try {
      const result = await crmSavedSearchBatchService.createAndSendFirstBatch({
        email,
        firstName:
          typeof body['firstName'] === 'string' ? body['firstName'] : undefined,
        lastName:
          typeof body['lastName'] === 'string' ? body['lastName'] : undefined,
        fullName:
          typeof body['fullName'] === 'string' ? body['fullName'] : undefined,
        phone: typeof body['phone'] === 'string' ? body['phone'] : undefined,
        suresendPersonId:
          typeof body['suresendPersonId'] === 'string'
            ? body['suresendPersonId']
            : undefined,
        repliersClientId,
        searchName,
        filters,
        alertFrequency:
          typeof body['notificationFrequency'] === 'string'
            ? body['notificationFrequency']
            : 'daily',
        notes: typeof body['notes'] === 'string' ? body['notes'] : undefined,
      })
      res.status(201).json({ ok: true, ...result })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch create failed'
      res.status(400).json({ error: message })
    }
  },
)

/**
 * POST /cron/crm-saved-search-digest
 *
 * Daily drip: email the next 100 queued listings for each due site-batch search.
 * Auth: x-cron-secret
 */
router.post(
  '/crm-saved-search-digest',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const limit = Math.min(
      100,
      Math.max(1, Number((req.body as { limit?: number })?.limit || 25)),
    )
    const result = await crmSavedSearchBatchService.processDueBatches(limit)
    res.json({ ok: true, ...result })
  },
)

/**
 * POST /cron/saved-search-digest
 *
 * Daily new-matches digest for site saved searches (site_digest).
 * Discovers net-new MLS, emails up to 100, carries remainder; skips if empty.
 * Auth: x-cron-secret
 *
 * Production schedule: in-process via `startInProcessCrons` (same web service).
 * Default: 30 6-21 * * * America/New_York (hourly; each search once a day in
 * its lead's send hour, see alertTiming.ts). Instant searches
 * run every 10 minutes instead (processInstantDigests).
 * Manual / HTTP: still available; `npm run cron:saved-search-digest` for one-shot.
 */
router.post(
  '/saved-search-digest',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const limit = Math.min(
      100,
      Math.max(1, Number((req.body as { limit?: number })?.limit || 25)),
    )
    const result = await siteSavedSearchDigestService.processDueDigests(limit)
    res.json({ ok: true, ...result })
  },
)

/**
 * POST /cron/open-house-emails  { dryRun?: boolean, email?: string }
 *
 * Friday open house email. dryRun counts buyers who would get one without
 * sending; email limits the run to one buyer. Sends only when
 * OPEN_HOUSE_EMAILS_LIVE=1 and SureSend is configured. Auth: x-cron-secret.
 * Production: in-process, Fridays 9 AM Eastern.
 */
router.post(
  '/open-house-emails',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const body = (req.body || {}) as { dryRun?: boolean; email?: string }
    const result = await processOpenHouseEmails({
      dryRun: body.dryRun === true,
      onlyEmail: typeof body.email === 'string' && body.email ? body.email : undefined,
    })
    res.json({ ok: true, ...result })
  },
)

/**
 * POST /cron/saved-home-alerts  { dryRun?: boolean }
 *
 * Emails buyers whose saved homes dropped in price, went under contract,
 * sold or came back on the market. dryRun counts changes without sending or
 * moving baselines. Auth: x-cron-secret. Production: in-process, hourly
 * at :40 from 8 AM to 8 PM Eastern.
 */
router.post(
  '/saved-home-alerts',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const dryRun = (req.body as { dryRun?: boolean })?.dryRun === true
    const result = await processSavedHomeAlerts({ dryRun })
    res.json({ ok: true, dryRun, ...result })
  },
)

/**
 * POST /cron/sold-alerts  { dryRun?: boolean }
 *
 * "Email me when homes here sell": emails owners the homes that closed in
 * their city, ZIP or neighborhood since their last email. dryRun counts
 * without sending. Auth: x-cron-secret. Production: in-process, Mondays
 * 6:30 AM Eastern.
 */
router.post(
  '/sold-alerts',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const dryRun = (req.body as { dryRun?: boolean })?.dryRun === true
    const result = await processSoldAlerts({ dryRun })
    res.json({ ok: true, dryRun, ...result })
  },
)

/**
 * POST /cron/lead-tag-sweep
 *
 * Removes 30-day-expired Zillow-parity rule tags ("Reengaged Buyer",
 * "Specific Home Interest", "Browsing New Area") from SureSend people and
 * drops their state docs. Removals go through the activity pipeline, so
 * failures land on the failed_leads retry queue.
 * Auth: x-cron-secret
 *
 * Production schedule: in-process via `startInProcessCrons`.
 * Default: 15 3 * * * America/New_York (3:15 AM Eastern).
 */
router.post(
  '/lead-tag-sweep',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const limit = Math.min(
      1000,
      Math.max(1, Number((req.body as { limit?: number })?.limit || 200)),
    )
    const result = await removeExpiredLeadTags(limit)
    res.json({ ok: true, ...result })
  },
)

/**
 * POST /cron/home-value-updates
 *
 * Sends due biweekly home-value valuation emails (nextSendAt <= now).
 * Auth: x-cron-secret
 *
 * Production schedule: in-process via `startInProcessCrons`.
 * Default: 0 9 * * * America/New_York.
 */
router.post(
  '/home-value-updates',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const { processDueHomeValueUpdates } = await import(
      '../services/homeValueSubscription.js'
    )
    const limit = Math.min(
      100,
      Math.max(1, Number((req.body as { limit?: number })?.limit || 50)),
    )
    const result = await processDueHomeValueUpdates(limit)
    res.json({ ok: true, ...result })
  },
)

/**
 * GET /cron/crm-saved-search-batch?email=&repliersClientId=
 * List site-batch CRM searches for a lead (widget merge).
 */
router.get(
  '/crm-saved-search-batch',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const email =
      typeof req.query['email'] === 'string' ? req.query['email'] : undefined
    const repliersClientId = Number(req.query['repliersClientId'] || 0) || undefined
    const searches = await crmSavedSearchBatchService.listForClient({
      email,
      repliersClientId,
    })
    res.json({ ok: true, searches })
  },
)

/**
 * DELETE /cron/crm-saved-search-batch/:id
 */
router.delete(
  '/crm-saved-search-batch/:id',
  requireCronSecret,
  async (req: Request, res: Response) => {
    const id = String(req.params['id'] || '')
    const email =
      typeof req.query['email'] === 'string' ? req.query['email'] : undefined
    const repliersClientId = Number(req.query['repliersClientId'] || 0) || undefined
    if (!id) {
      res.status(400).json({ error: 'id required' })
      return
    }
    const ok = await crmSavedSearchBatchService.deleteForClient(id, {
      email,
      repliersClientId,
    })
    if (!ok) {
      res.status(404).json({ error: 'Not found' })
      return
    }
    res.json({ ok: true })
  },
)

// ─────────────────────────────────────────────────────────────────────────────
// POST /cron/listings-bulk-cache
//
// One-time (or on-demand) bulk warm-up: paginates every active listing through
// Repliers and writes each one into the shared Redis "single listing" cache so
// that subsequent Express GET /listings/:mlsNumber calls are served from Redis
// without touching Repliers.
//
// Design decisions:
//   • Uses the EXACT same cache-key shape as the production route so there is
//     no dual-key lookup and no additional Express code change required.
//   • Fields string is a copy of the frontend getPdpFields() output — keep it
//     in sync if pdpFields in configs/defaults/filters.ts changes.
//   • TTL is controlled by CACHE_LISTINGS_SINGLE_REDIS_TTL_MS (default 1 h).
//   • 4 req/s (250 ms inter-page delay) — well under Repliers' 8 req/s limit.
//   • boardIds 175 + 177 match the tenant's MLS configuration.
//   • Returns 202 immediately; logs progress bar to stdout in background.
//
// Auth: x-cron-secret header
// ─────────────────────────────────────────────────────────────────────────────

/** All fields requested by the PDP (mirrors frontend getPdpFields()).
 *  Update this string whenever src/configs/defaults/filters.ts pdpFields changes. */
const BULK_CACHE_PDP_FIELDS = [
  'mlsNumber','status','standardStatus','class','type','listPrice','listDate',
  'lastStatus','soldPrice','soldDate','originalPrice','listPriceLog','address',
  'map','images','openHouse','estimate','imagesScore','details','lot',
  'daysOnMarket','boardId','rooms','taxes','agents','condominium','nearby',
  'history','comparables','timestamps','office','permissions','updatedOn',
  // raw.* extras ─────────────────────────────────────────────────────────────
  'raw.AccessibilityFeatures','raw.Appliances','raw.ArchitecturalStyle',
  'raw.AssociationAmenities','raw.AssociationFee','raw.AssociationFeeFrequency',
  'raw.AssociationFeeIncludes','raw.AssociationName','raw.AssociationPhone',
  'raw.AssociationYN','raw.AttachedGarageYN','raw.AvailabilityDate',
  'raw.BathroomsFull','raw.BathroomsHalf','raw.BathroomsTotalInteger',
  'raw.BedroomsTotal','raw.BuilderModel','raw.BuilderName',
  'raw.BuildingAreaSource','raw.BuildingAreaTotal','raw.CarportYN',
  'raw.CommonInterest','raw.CommunityFeatures','raw.ConstructionMaterials',
  'raw.Cooling','raw.CoolingYN','raw.CoveredSpaces','raw.CumulativeDaysOnMarket',
  'raw.CustomProperty_AdditionalFeeYN','raw.CustomProperty_ComplexName',
  'raw.CustomProperty_CustomFields_HousingOlderPersonsAct',
  'raw.CustomProperty_CustomFields_LeaseTimesPerYear',
  'raw.CustomProperty_CustomFields_RoomsDescription',
  'raw.CustomProperty_CustomFields_TypeofAssociation',
  'raw.CustomProperty_DevelopmentName','raw.CustomProperty_GuestHouseYN',
  'raw.CustomProperty_MembershipRequiredYN','raw.CustomProperty_Restrictions',
  'raw.CustomProperty_StormProtection','raw.CustomProperty_UnitLocation',
  'raw.CustomProperty_MilestoneInspection','raw.CustomProperty_MilestoneInspectionYN',
  'raw.DelayedMarketingYN','raw.DirectionFaces','raw.DoorFeatures','raw.Electric',
  'raw.ElementarySchool','raw.EntryLevel','raw.ExistingLeaseType',
  'raw.ExteriorFeatures','raw.Fencing','raw.FireplaceFeatures','raw.FireplaceYN',
  'raw.Flooring','raw.FoundationDetails','raw.Furnished','raw.GarageSpaces',
  'raw.GarageYN','raw.GreenEnergyEfficient','raw.Heating','raw.HeatingYN',
  'raw.HighSchool','raw.InteriorFeatures','raw.InternetAddressDisplayYN',
  'raw.InternetAutomatedValuationDisplayYN','raw.InternetEntireListingDisplayYN',
  'raw.LaundryFeatures','raw.LeaseAmount','raw.LeaseAmountFrequency',
  'raw.LeaseAssignableYN','raw.LeaseConsideredYN','raw.LeaseTerm','raw.Levels',
  'raw.ListAOR','raw.ListingAgreement','raw.ListingContractDate','raw.ListingId',
  'raw.ListingService','raw.ListingTerms','raw.LivingArea','raw.LivingAreaSource',
  'raw.LotFeatures','raw.LotSizeAcres','raw.LotSizeArea','raw.LotSizeSquareFeet',
  'raw.MainLevelBathrooms','raw.MainLevelBedrooms','raw.MiddleOrJuniorSchool',
  'raw.MilestoneInspection','raw.MilestoneInspectionYN','raw.MLSAreaMajor',
  'raw.MLSAreaMinor','raw.NewConstructionYN','raw.OccupantType',
  'raw.OpenParkingSpaces','raw.OpenParkingYN','raw.OtherEquipment',
  'raw.OtherStructures','raw.OwnerPays','raw.ParcelNumber','raw.ParkingFeatures',
  'raw.ParkingTotal','raw.PatioAndPorchFeatures','raw.PetsAllowed',
  'raw.PetsAllowedYN','raw.PoolFeatures','raw.PoolPrivateYN','raw.Possession',
  'raw.PropertyAttachedYN','raw.PropertyCondition','raw.PropertySubType',
  'raw.RentIncludes','raw.RoadFrontageType','raw.RoadResponsibility',
  'raw.RoadSurfaceType','raw.Roof','raw.RoomsTotal','raw.RoomType',
  'raw.SecurityFeatures','raw.SeniorCommunityYN','raw.Sewer','raw.SpaFeatures',
  'raw.SpaYN','raw.SpecialListingConditions','raw.Stories','raw.StoriesTotal',
  'raw.StructureType','raw.SubdivisionName','raw.TaxAnnualAmount',
  'raw.TaxLegalDescription','raw.TaxYear','raw.TenantPays','raw.UniversalParcelId',
  'raw.Utilities','raw.View','raw.VirtualTourURLBranded','raw.VirtualTourURLUnbranded',
  'raw.WaterBodyName','raw.WaterSource','raw.WaterfrontFeatures','raw.WaterfrontYN',
  'raw.WindowFeatures','raw.YearBuilt','raw.YearBuiltDetails','raw.YearRoof',
  'raw.Zoning','raw.ZoningDescription',
].join(',')

/** LiveBy location types embedded in every PDP fetch (mirrors APIPropertyDetails). */
const BULK_CACHE_LOC_TYPE = ['neighborhood','postalCode','district','schoolDistrict','school']

/** MLS board IDs for this tenant (mirrors src/configs/defaults/page-generation.ts). */
const BULK_CACHE_BOARD_IDS = [175, 177]

/** Max listings per Repliers page. Repliers hard-caps at 200 for GET requests. */
const BULK_CACHE_PAGE_SIZE = 200

/** Pages to fetch in parallel per batch. Each page takes ~10s with LiveBy. */
const BULK_CACHE_CONCURRENCY = 4

/** Delay between parallel batches (ms) — keeps Repliers well under 8 req/s. */
const BULK_CACHE_DELAY_MS = 500

function bulkProgressBar(done: number, total: number, width = 25): string {
  const pct = total > 0 ? Math.min(1, done / total) : 0
  const filled = Math.round(pct * width)
  const bar = '█'.repeat(filled) + '░'.repeat(width - filled)
  return `|${bar}| ${(pct * 100).toFixed(1)}%`
}

function bulkEta(done: number, total: number, elapsedMs: number): string {
  if (done === 0) return '?'
  const rate = done / (elapsedMs / 1000)   // listings/s
  const remaining = (total - done) / rate   // seconds
  if (remaining < 60) return `${remaining.toFixed(0)}s`
  return `${(remaining / 60).toFixed(1)}m`
}

/**
 * POST /cron/listings-bulk-cache
 *
 * Starts a background job that pages through ALL active listings on every
 * configured MLS board and writes each one into Redis using the identical
 * cache-key format as the production GET /listings/:mlsNumber route.
 *
 * Returns 202 immediately.  Progress is logged to stdout.
 * Trigger manually:
 *   curl -X POST https://<backend>/api/cron/listings-bulk-cache \
 *        -H "x-cron-secret: $CRON_SECRET"
 */
router.post('/listings-bulk-cache', requireCronSecret, (req: Request, res: Response) => {
  res.status(202).json({
    status: 'started',
    message: 'Background bulk-cache sync started — watch server logs for progress.',
    boards: BULK_CACHE_BOARD_IDS,
    pageSize: BULK_CACHE_PAGE_SIZE,
    ratePerSec: (1000 / BULK_CACHE_DELAY_MS).toFixed(1),
  })

  // Run entirely in the background — do NOT await.
  void (async () => {
    const grandStart = Date.now()
    let grandCached = 0
    let grandErrors = 0

    console.log(
      `[listings-bulk-cache] ▶ Starting full listing cache warm-up | boards: ${BULK_CACHE_BOARD_IDS.join(', ')}`,
    )

    for (const boardId of BULK_CACHE_BOARD_IDS) {
      // ── 1. Probe: get total count ──────────────────────────────────────────
      let total = 0
      let numPages = 0
      try {
        const probe = await repliersListings.search({
          boardId,
          status: 'A',
          limit: 1,
        } as unknown as Parameters<typeof repliersListings.search>[0])
        total    = probe.count    ?? 0
        numPages = probe.numPages ?? 0
        console.log(
          `[listings-bulk-cache] board ${boardId}: ${total.toLocaleString()} active listings across ${numPages} pages`,
        )
      } catch (err) {
        console.error(`[listings-bulk-cache] board ${boardId}: probe failed — skipping board`, err)
        continue
      }

      if (total === 0) {
        console.log(`[listings-bulk-cache] board ${boardId}: 0 listings — skipping`)
        continue
      }

      // ── 2. Paginate (parallel batches) ────────────────────────────────────
      let processed = 0
      let cached    = 0
      let errors    = 0
      const boardStart = Date.now()

      /** Fetch one page, cache all its listings, return count cached. */
      async function fetchAndCachePage(page: number): Promise<{ cached: number; errors: number }> {
        let pageCached = 0
        let pageErrors = 0
        try {
          const response = await repliersListings.search({
            boardId,
            status: 'A',
            limit: BULK_CACHE_PAGE_SIZE,
            pageNum: page,
            fields: BULK_CACHE_PDP_FIELDS,
            locations: true,
            locationsSource: 'LiveBy',
            locationsType: BULK_CACHE_LOC_TYPE,
          } as unknown as Parameters<typeof repliersListings.search>[0])

          const listings = response.listings ?? []

          // ── Cache each listing ────────────────────────────────────────────
          for (const listing of listings) {
            try {
              // Key must EXACTLY match what GET /listings/:mlsNumber builds
              // so the production route gets a Redis hit without any changes.
              const cacheKey = JSON.stringify({
                mls: listing.mlsNumber,
                boardId,
                fields: BULK_CACHE_PDP_FIELDS,
                locations: true,
                locationsSource: 'LiveBy',
                locationsType: BULK_CACHE_LOC_TYPE,
              })
              await setListingSingleInRedis(cacheKey, listing)
              pageCached++
            } catch (writeErr) {
              pageErrors++
              grandErrors++
              console.error(
                `[listings-bulk-cache] board ${boardId} mls ${listing.mlsNumber}: redis write error`,
                writeErr,
              )
            }
          }
        } catch (pageErr) {
          pageErrors++
          grandErrors++
          console.error(`[listings-bulk-cache] board ${boardId} page ${page}: fetch error`, pageErr)
        }
        return { cached: pageCached, errors: pageErrors }
      }

      // Process pages in parallel batches of BULK_CACHE_CONCURRENCY
      for (let batchStart = 1; batchStart <= numPages; batchStart += BULK_CACHE_CONCURRENCY) {
        const batchPages: number[] = []
        for (let p = batchStart; p < batchStart + BULK_CACHE_CONCURRENCY && p <= numPages; p++) {
          batchPages.push(p)
        }

        const results = await Promise.all(batchPages.map(fetchAndCachePage))

        for (const r of results) {
          cached    += r.cached
          errors    += r.errors
          processed += r.cached + r.errors  // count attempted regardless
          grandCached += r.cached
        }

        // ── Progress bar ──────────────────────────────────────────────────
        const elapsedMs = Date.now() - boardStart
        const bar  = bulkProgressBar(processed, total)
        const eta  = bulkEta(processed, total, elapsedMs)
        const rate = processed / Math.max(1, elapsedMs / 1000)
        console.log(
          `[listings-bulk-cache] board ${boardId} ${bar}` +
          ` ${processed.toLocaleString()}/${total.toLocaleString()}` +
          ` | pages ${batchPages[0]}-${batchPages[batchPages.length - 1]}/${numPages}` +
          ` | ${(elapsedMs / 1000).toFixed(0)}s elapsed | ~${eta} remaining` +
          ` | ${(rate * 60).toFixed(0)} listings/min` +
          ` | errors: ${errors}`,
        )

        if (errors >= 20) {
          console.error(`[listings-bulk-cache] board ${boardId}: 20 errors — aborting board`)
          break
        }

        await new Promise((r) => setTimeout(r, BULK_CACHE_DELAY_MS))
      }

      const boardElapsed = ((Date.now() - boardStart) / 1000).toFixed(1)
      console.log(
        `[listings-bulk-cache] ✅ board ${boardId} complete:` +
        ` ${cached.toLocaleString()} cached, ${errors} errors, ${boardElapsed}s`,
      )
    }

    const grandElapsed = ((Date.now() - grandStart) / 1000).toFixed(1)
    console.log(
      `[listings-bulk-cache] 🏁 All boards done:` +
      ` ${grandCached.toLocaleString()} total cached, ${grandErrors} total errors, ${grandElapsed}s`,
    )
  })()
})

/**
 * POST /cron/reverse-prospecting
 *
 * Daily at 7:30 AM ET (in-process cron; this route is the admin Run now):
 * match yesterday's new listings and price drops to FHF
 * (and Ruuster, when RUUSTER_API_KEY is set) leads. Dry run unless
 * REVERSE_PROSPECTING_LIVE=1. Detached: replies 202; with Ruuster on it can
 * run ~30 min because Ruuster allows 20 lookups a minute.
 *
 * GET /cron/reverse-prospecting/latest returns the latest run's matches.
 * Auth (both): x-cron-secret: <CRON_SECRET>
 */
router.post('/reverse-prospecting', requireCronSecret, async (_req: Request, res: Response) => {
  if (inFlightCronJobs.has('reverse-prospecting')) {
    return res.status(409).json({ ok: false, error: 'reverse-prospecting already running' })
  }
  inFlightCronJobs.add('reverse-prospecting')
  res.status(202).json({ ok: true, started: true, job: 'reverse-prospecting' })
  try {
    const summary = await runReverseProspecting()
    console.log('[cron/reverse-prospecting]', JSON.stringify(summary))
  } catch (err) {
    console.error('[cron/reverse-prospecting] failed:', err instanceof Error ? err.message : err)
  } finally {
    inFlightCronJobs.delete('reverse-prospecting')
  }
})

router.get('/reverse-prospecting/latest', requireCronSecret, async (_req: Request, res: Response) => {
  try {
    res.json(await latestReverseProspectReport())
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

/**
 * POST /cron/lead-field-sync
 *
 * "FHF | ..." SureSend custom fields. DRY RUN by default: returns the field
 * values it would write (first 25 leads) plus any field labels missing in
 * SureSend, and changes nothing.
 * Body: { emails?: string[], limit?: number, backfill?: boolean, live?: boolean }
 *   backfill — queue every site user (state only, no SureSend writes)
 *   live     — write to SureSend; also requires LEAD_FIELD_SYNC_LIVE=1
 * Auth: x-cron-secret
 */
router.post('/lead-field-sync', requireCronSecret, async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as {
      emails?: unknown
      limit?: number
      backfill?: boolean
      live?: boolean
    }
    const queued = body.backfill === true ? await queueAllSiteUsers() : undefined
    const emails = Array.isArray(body.emails) ? body.emails.map(String).filter(Boolean) : undefined
    const live = body.live === true && config.cron.leadFieldSync.live
    const result = await syncLeadFields({
      live,
      ...(emails ? { emails } : {}),
      ...(body.limit ? { limit: Number(body.limit) } : {}),
    })
    res.json({ ok: true, ...(queued !== undefined ? { queued } : {}), ...result })
  } catch (err) {
    console.error('[cron/lead-field-sync]', err)
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
})

export default router
