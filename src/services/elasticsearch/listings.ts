import { createHash } from 'node:crypto'
import type { Client } from '@elastic/elasticsearch'
import type { RplListingsSingle } from '../repliers/listings.js'
import {
  EXCLUDED_PROPERTY_STYLES,
  isExcludedPropertyStyle,
} from '../../config/excludedPropertyStyles.js'
import { applyVillaStyle, applyVillaSubtypeFilter } from '../../config/villaSubtype.js'
import {
  EXCLUDED_PROPERTY_TYPES,
  isCommercialListing,
} from '../../config/excludedPropertyTypes.js'
import { RplLastStatus, RplStandardStatus, RplType } from '../../types/repliers.js'
import { parseRepliersMap, type Ring } from '../../lib/polygonSearch.js'
import {
  esClassValues,
  ES_FILTER_RAW_FIELDS,
  ES_STORED_RAW_FIELDS,
  PARITY_DOC_VERSION,
  rawValues,
  type EsSearchPlan,
} from './listingSearchPlan.js'
import { isInternetDisplayOptedOut } from '../scrubber/sellerFlags.js'

const EXCLUDED_STYLE_MUST_NOT = {
  terms: { 'details.style.keyword': [...EXCLUDED_PROPERTY_STYLES] },
}

/** Commercial listings never leave the index (Andy, 2026-12-16). */
const COMMERCIAL_MUST_NOT = {
  terms: { 'details.propertyType': [...EXCLUDED_PROPERTY_TYPES] },
}

export const LISTINGS_INDEX = 'listings'

/** Statuses MLS Articles XX/XXI authorize for public sitemap / discovery. */
const PUBLIC_STANDARD_STATUSES = new Set<string>([
  RplStandardStatus.Active,
  RplStandardStatus.ActiveUnderContract,
  RplStandardStatus.ComingSoon,
  RplStandardStatus.Pending,
  RplStandardStatus.Closed,
])

const HIDDEN_STANDARD_STATUSES = new Set<string>([
  RplStandardStatus.Expired,
  RplStandardStatus.Withdrawn,
  RplStandardStatus.Canceled,
  RplStandardStatus.Hold,
])

const HIDDEN_LAST_STATUSES = new Set<string>([
  RplLastStatus.Exp,
  RplLastStatus.Ter,
  RplLastStatus.Sus,
  RplLastStatus.Dft,
])

function listingStandardStatus(listing: RplListingsSingle): string | undefined {
  const ss = (listing as Record<string, unknown>)['standardStatus']
  return typeof ss === 'string' ? ss : undefined
}

/** True when a listing must not appear in public discovery (sitemap / search index). */
export function isHiddenOffMarketListing(listing: RplListingsSingle): boolean {
  const ss = listingStandardStatus(listing)
  if (ss) return HIDDEN_STANDARD_STATUSES.has(ss)
  return HIDDEN_LAST_STATUSES.has(String(listing.lastStatus ?? ''))
}

/**
 * Derive the permanent address slug — mirrors generateStaticPropertyUrl in the frontend.
 * Format: {streetNumber}-[direction]-{streetName}-{streetSuffix}-[unitNumber]-{city}-{state}-{zip}
 *
 * streetDirectionPrefix (e.g. "SW" for "1500 SW 15th Street") is included
 * between the street number and name when present, matching the frontend logic.
 */
export function deriveSlug(listing: RplListingsSingle): string | null {
  const addr = listing.address as Record<string, string | undefined>
  if (!addr) return null

  // Prefer streetDirectionPrefix (pre-street), fall back to streetDirection.
  const direction = addr['streetDirectionPrefix'] || addr['streetDirection'] || ''
  const unitNumber = (addr['unitNumber'] || '')
    .trim()
    .replace(/^(?:#|apt|apartment|unit)\s*/i, '')
    .trim()

  const street = [
    addr['streetNumber'],
    direction || undefined,
    addr['streetName'],
    addr['streetSuffix'],
    unitNumber && unitNumber !== addr['streetNumber'] ? unitNumber : undefined
  ]
    .filter(Boolean)
    .join('-')

  const parts = [street, addr['city'], addr['state'], addr['zip']].filter(Boolean)
  if (parts.length < 3) return null

  return parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export class ElasticsearchListingsService {
  constructor(private client: Client) {}

  // ── Circuit-breaker — avoids per-request error spam when the cluster is down ──
  private _available: boolean | null = null  // null = not yet probed
  private _lastProbeAt = 0
  private readonly _probeIntervalMs = 5 * 60 * 1000  // re-probe every 5 min

  private async isAvailable(): Promise<boolean> {
    const now = Date.now()
    if (this._available !== null && now - this._lastProbeAt < this._probeIntervalMs) {
      return this._available
    }
    try {
      await this.client.ping()
      if (this._available === false) {
        console.log('[elasticsearch] cluster connection restored — resuming ES operations')
      }
      this._available = true
    } catch {
      if (this._available !== false) {
        console.warn('[elasticsearch] cluster unreachable — ES features disabled until connection is restored. Check ELASTICSEARCH_URL in .env')
      }
      this._available = false
    }
    this._lastProbeAt = now
    return this._available
  }

  async ensureIndex(): Promise<void> {
    if (!await this.isAvailable()) return
    const exists = await this.client.indices.exists({ index: LISTINGS_INDEX })
    if (exists) return

    await this.client.indices.create({
      index: LISTINGS_INDEX,
      mappings: {
        properties: {
          slug: { type: 'keyword' },
          mlsNumber: { type: 'keyword' },
          boardId: { type: 'integer' },
          status: { type: 'keyword' },
          lastStatus: { type: 'keyword' },
          standardStatus: { type: 'keyword' },
          displayPublic: { type: 'keyword' },
          listDate: { type: 'date', format: 'yyyy-MM-dd||strict_date_optional_time' },
          soldDate: { type: 'date', format: 'yyyy-MM-dd||strict_date_optional_time' },
          listPrice: { type: 'float' },
          soldPrice: { type: 'float' },
          daysOnMarket: { type: 'integer' },
          type: { type: 'keyword' },
          /** Geo for map-viewport / draw-tool histogram + search filters. */
          location: { type: 'geo_point' },
          syncedAt: { type: 'date' },
          class: { type: 'keyword' },
          address: {
            properties: {
              streetNumber: { type: 'keyword' },
              streetName: { type: 'text', fields: { keyword: { type: 'keyword' } } },
              streetSuffix: { type: 'keyword' },
              streetDirection: { type: 'keyword' },
              streetDirectionPrefix: { type: 'keyword' },
              unitNumber: { type: 'keyword' },
              city: { type: 'text', fields: { keyword: { type: 'keyword' } } },
              state: { type: 'keyword' },
              zip: { type: 'keyword' },
              area: { type: 'keyword' },
              neighborhood: { type: 'keyword' }
            }
          },
          details: {
            properties: {
              numBedrooms: { type: 'integer' },
              numBedroomsPlus: { type: 'integer' },
              numBathrooms: { type: 'float' },
              numBathroomsHalf: { type: 'float' },
              sqft: { type: 'keyword' },
              yearBuilt: { type: 'keyword' },
              description: { type: 'text' },
              propertyType: { type: 'keyword' },
              style: { type: 'text', fields: { keyword: { type: 'keyword' } } },
              swimmingPool: { type: 'keyword' }
            }
          },
          images: { type: 'keyword' },
          history: { type: 'object', enabled: false },
          office: { type: 'object', enabled: false },
          timestamps: { type: 'object', enabled: false }
        }
      }
    })
  }

  async deleteListing(mlsNumber: string, boardId: number): Promise<void> {
    if (!await this.isAvailable()) return
    try {
      await this.client.delete({
        index: LISTINGS_INDEX,
        id: `${mlsNumber}-${boardId}`,
      })
    } catch (err: any) {
      // 404 = already gone — fine for idempotent cleanup of hidden statuses.
      if (err?.meta?.statusCode !== 404 && err?.statusCode !== 404) {
        throw err
      }
    }
  }

  private toDoc(listing: RplListingsSingle, boardId: number, slug: string) {
    // MLS villas Repliers files as single family are stored as Villa.
    applyVillaStyle(listing)
    const lat = listing.map?.latitude != null ? parseFloat(String(listing.map.latitude)) : NaN
    const lon = listing.map?.longitude != null ? parseFloat(String(listing.map.longitude)) : NaN
    const location =
      Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null

    return {
      slug,
      mlsNumber: listing.mlsNumber,
      boardId,
      status: listing.status,
      lastStatus: listing.lastStatus,
      standardStatus: listingStandardStatus(listing) ?? null,
      displayPublic: (listing.permissions as Record<string, string> | undefined)?.displayPublic ?? null,
      listDate: listing.listDate || null,
      soldDate: (listing.timestamps as Record<string, string | null> | undefined)?.soldDate || null,
      listPrice: listing.listPrice ? parseFloat(String(listing.listPrice)) : null,
      soldPrice: listing.soldPrice ? parseFloat(String(listing.soldPrice)) : null,
      daysOnMarket: listing.daysOnMarket || null,
      type: listing.type,
      class: (listing as Record<string, unknown>)['class'] ?? null,
      location,
      address: listing.address,
      details: listing.details,
      images: Array.isArray(listing.images) ? listing.images : [],
      photoCount: typeof listing.photoCount === 'number' ? listing.photoCount : null,
      history: listing.history || [],
      office: listing.office,
      timestamps: listing.timestamps,
      ...searchCardFields(listing),
      syncedAt: new Date().toISOString()
    }
  }

  /**
   * Ensure `location` geo_point exists on an already-created index
   * (ensureIndex is a no-op when the index already exists).
   */
  async ensureHistogramMappings(): Promise<boolean> {
    if (!(await this.isAvailable())) return false
    await this.ensureIndex()
    try {
      await this.client.indices.putMapping({
        index: LISTINGS_INDEX,
        properties: {
          location: { type: 'geo_point' },
          class: { type: 'keyword' },
          details: {
            properties: {
              style: {
                type: 'text',
                fields: { keyword: { type: 'keyword' } },
              },
              swimmingPool: { type: 'keyword' },
              numBedroomsPlus: { type: 'integer' },
              numBathroomsHalf: { type: 'float' },
            },
          },
          address: {
            properties: {
              unitNumber: { type: 'keyword' },
              streetDirection: { type: 'keyword' },
              streetDirectionPrefix: { type: 'keyword' },
            },
          },
        },
      })
    } catch (err: unknown) {
      // Already mapped / conflict — still usable if location exists.
      const msg = err instanceof Error ? err.message : String(err)
      if (!/already|exists|mapper/i.test(msg)) {
        console.warn('[elasticsearch] putMapping(location) failed:', msg)
      }
    }
    return true
  }

  /**
   * Sparse map pins from the ES geo index — no Repliers round-trip.
   * Returns null when ES is down so callers can fall back.
   */
  async searchMapPins(
    filters: Record<string, unknown>,
    limit = 600,
    clubNeighborhoods: string[] = []
  ): Promise<{ listings: object[]; count: number } | null> {
    if (!(await this.ensureHistogramMappings())) return null

    const size = Math.max(1, Math.min(Math.floor(limit) || 600, 1000))
    // Stable seed for ~1 minute so identical pans reuse the same sample.
    const seed = Math.floor(Date.now() / 60_000)

    try {
      const result = await this.client.search({
        index: LISTINGS_INDEX,
        size,
        track_total_hits: true,
        query: {
          function_score: {
            query: this.buildHistogramQuery(filters, clubNeighborhoods),
            functions: [
              { random_score: { seed, field: 'mlsNumber' } },
            ],
            boost_mode: 'replace',
          },
        },
        _source: [
          'mlsNumber',
          'boardId',
          'status',
          'lastStatus',
          'standardStatus',
          'listPrice',
          'listDate',
          'type',
          'class',
          'location',
          'address',
          'details',
          'images',
          'timestamps',
        ],
      })

      const total =
        typeof result.hits.total === 'number'
          ? result.hits.total
          : (result.hits.total?.value ?? 0)

      const listings = result.hits.hits
        .map((hit) => esDocToMapPin(hit._source as Record<string, unknown>))
        .filter((p): p is Record<string, unknown> => p != null)

      return { listings, count: total }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] searchMapPins failed:', msg)
      return null
    }
  }

  /** Bulk delete by MLS number; returns how many ES removed (404s don't count). */
  async deleteListings(mlsNumbers: string[], boardId: number): Promise<number> {
    if (mlsNumbers.length === 0 || !await this.isAvailable()) return 0
    const result = await this.client.bulk({
      operations: mlsNumbers.map((m) => ({ delete: { _index: LISTINGS_INDEX, _id: `${m}-${boardId}` } })),
    })
    return result.items.filter((item) => item.delete?.result === 'deleted').length
  }

  async upsertListing(listing: RplListingsSingle, boardId: number): Promise<void> {
    if (!await this.isAvailable()) return
    const slug = deriveSlug(listing)
    if (!slug) return

    // Expired / Canceled / Withdrawn / Hold must never stay in the public index.
    // Timeshare / Cabana / Co-Ownership and commercial are also removed from the site index.
    if (
      isHiddenOffMarketListing(listing) ||
      isExcludedPropertyStyle(listing.details?.style) ||
      isCommercialListing(listing)
    ) {
      await this.deleteListing(listing.mlsNumber, boardId)
      return
    }

    await this.client.index({
      index: LISTINGS_INDEX,
      id: `${listing.mlsNumber}-${boardId}`,
      document: this.toDoc(listing, boardId, slug)
    })
  }

  async bulkUpsert(listings: Array<RplListingsSingle & { boardId: number }>): Promise<{ indexed: number; skipped: number; unchanged: number }> {
    if (!await this.isAvailable()) return { indexed: 0, skipped: listings.length, unchanged: 0 }
    const ops: object[] = []
    const writes: Array<{ id: string; doc: Record<string, unknown> & { docHash: string } }> = []
    let skipped = 0

    for (const listing of listings) {
      const slug = deriveSlug(listing)
      if (!slug) {
        skipped++
        continue
      }

      if (
        isHiddenOffMarketListing(listing) ||
        isExcludedPropertyStyle(listing.details?.style) ||
        isCommercialListing(listing)
      ) {
        ops.push({ delete: { _index: LISTINGS_INDEX, _id: `${listing.mlsNumber}-${listing.boardId}` } })
        skipped++
        continue
      }

      const doc = this.toDoc(listing, listing.boardId, slug)
      writes.push({ id: `${listing.mlsNumber}-${listing.boardId}`, doc: { ...doc, docHash: listingDocHash(doc) } })
    }

    // Rewriting a listing that has not changed is what Elastic bills most for
    // (ingest), and the incremental runs see the same listings many times a day.
    const stored = await this.storedDocHashes(writes.map((w) => w.id))
    let unchanged = 0
    for (const w of writes) {
      if (stored.get(w.id) === w.doc.docHash) {
        unchanged++
        continue
      }
      ops.push({ index: { _index: LISTINGS_INDEX, _id: w.id } })
      ops.push(w.doc)
    }

    if (ops.length === 0) return { indexed: 0, skipped, unchanged }

    const result = await this.client.bulk({ operations: ops })
    const indexed = result.items.filter((item) => !item.index?.error && !item.delete?.error).length
    return { indexed, skipped, unchanged }
  }

  /** docHash of each stored doc by id; empty on any error, so the caller just writes. */
  private async storedDocHashes(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    if (ids.length === 0) return out
    try {
      const res = await this.client.mget({ index: LISTINGS_INDEX, ids, _source_includes: ['docHash'] })
      for (const d of res.docs as Array<{ _id: string; found?: boolean; _source?: { docHash?: string } }>) {
        if (d.found && d._source?.docHash) out.set(d._id, d._source.docHash)
      }
    } catch {
      // Fall through: writing every doc is the old behavior.
    }
    return out
  }

  /**
   * Return a paginated list of all indexed slugs for sitemap generation.
   * Uses sort-based pagination for stable, efficient traversal.
   *
   * @param allowedNeighborhoods  When non-empty (club-communities-only tenant),
   *   only slugs whose `address.neighborhood` is in this set are returned.
   *   Listings with no neighborhood field are also included (conservative —
   *   avoids dropping valid club listings with sparse address data).
   */
  async getAllSlugs(
    page: number,
    limit: number,
    allowedNeighborhoods?: string[],
  ): Promise<{ slugs: Array<{ slug: string; syncedAt: string }>; total: number }> {
    if (!await this.isAvailable()) return { slugs: [], total: 0 }
    const from = (page - 1) * limit

    // Build the must clause.  When allowedNeighborhoods is non-empty, gate to
    // club neighborhoods OR listings that have no neighborhood stored.
    const mustClauses: object[] =
      allowedNeighborhoods && allowedNeighborhoods.length > 0
        ? [
            { exists: { field: 'slug' } },
            {
              bool: {
                should: [
                  { bool: { must_not: { exists: { field: 'address.neighborhood' } } } },
                  { terms: { 'address.neighborhood': allowedNeighborhoods } },
                ],
                minimum_should_match: 1,
              },
            },
          ]
        : [{ exists: { field: 'slug' } }]

    const result = await this.client.search({
      index: LISTINGS_INDEX,
      from,
      size: limit,
      _source: ['slug', 'syncedAt'],
      sort: [{ syncedAt: { order: 'desc' as const } }],
      // Exclude suppressed listings and MLS-forbidden off-market statuses
      // (Expired / Canceled / Withdrawn / Hold). Docs without standardStatus
      // fall back to lastStatus; docs missing both fields stay (pre-migration).
      query: {
        bool: {
          must: mustClauses,
          must_not: [
            { term: { displayPublic: 'N' } },
      // Seller opted out of internet display (Repliers drops these with
      // displayInternetEntireListing=Y).
      { term: { internetDisplay: 'N' } },
            { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
            { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
            EXCLUDED_STYLE_MUST_NOT,
            COMMERCIAL_MUST_NOT,
          ],
          // Prefer publicly authorized statuses when standardStatus is present.
          // Docs without the field (legacy) are kept unless lastStatus matched above.
          should: [
            { bool: { must_not: { exists: { field: 'standardStatus' } } } },
            { terms: { standardStatus: [...PUBLIC_STANDARD_STATUSES] } },
          ],
          minimum_should_match: 1,
        },
      },
    })

    const total =
      typeof result.hits.total === 'number'
        ? result.hits.total
        : (result.hits.total?.value ?? 0)

    return {
      slugs: result.hits.hits.map((h) => {
        const src = h._source as Record<string, string>
        return { slug: src['slug'] ?? '', syncedAt: src['syncedAt'] ?? '' }
      }),
      total,
    }
  }

  /**
   * SEO 2.3 — stable PIT + search_after walk of indexable active sale rows.
   */
  async forEachSitemapRow(
    onRow: (row: { slug: string; updatedOn: string | null; images: string[] }) => void,
    allowedNeighborhoods?: string[],
  ): Promise<void> {
    if (!(await this.isAvailable())) {
      throw new Error('Elasticsearch unavailable')
    }

    const must: object[] = [
      // RplType.Sale = 'sale' but Repliers stores the type capitalized ('Sale').
      // Use terms to match both casing variants stored in the index.
      { terms: { type: [RplType.Sale, 'Sale'] } },
      // Include listings where standardStatus is explicitly Active/ComingSoon,
      // OR where standardStatus is absent (legacy listings that pre-date RESO).
      {
        bool: {
          should: [
            { bool: { must_not: { exists: { field: 'standardStatus' } } } },
            { terms: { standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon] } },
          ],
          minimum_should_match: 1,
        },
      },
    ]
    const must_not: object[] = [
      { term: { displayPublic: 'N' } },
      // Seller opted out of internet display (Repliers drops these with
      // displayInternetEntireListing=Y).
      { term: { internetDisplay: 'N' } },
      EXCLUDED_STYLE_MUST_NOT,
      COMMERCIAL_MUST_NOT,
      // Exclude listings with known off-market standardStatus values.
      { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
    ]

    if (allowedNeighborhoods?.length) {
      must.push({
        bool: {
          should: [
            { bool: { must_not: { exists: { field: 'address.neighborhood' } } } },
            { terms: { 'address.neighborhood': allowedNeighborhoods } },
          ],
          minimum_should_match: 1,
        },
      })
    }

    const pit = await this.client.openPointInTime({ index: LISTINGS_INDEX, keep_alive: '5m' })
    let searchAfter: import('@elastic/elasticsearch/lib/api/types').SortResults | undefined

    try {
      for (;;) {
        const result = await this.client.search({
          size: 500,
          pit: { id: pit.id, keep_alive: '5m' },
          sort: [{ mlsNumber: 'asc' }],
          ...(searchAfter ? { search_after: searchAfter } : {}),
          query: { bool: { must, must_not } },
          _source: ['slug', 'syncedAt', 'images', 'address', 'mlsNumber'],
        })

        const hits = result.hits.hits
        if (!hits.length) break

        for (const hit of hits) {
          const src = (hit._source ?? {}) as Record<string, unknown>
          // Use stored slug when present; derive from address for legacy docs
          // that were indexed before the slug field was added to the schema.
          const storedSlug = String(src['slug'] ?? '').trim()
          const slug = storedSlug || deriveSlug(src as unknown as RplListingsSingle) || ''
          if (!slug || !/-[a-z]{2}-\d{5}$/.test(slug)) continue
          const images = Array.isArray(src['images'])
            ? (src['images'] as unknown[]).filter((u): u is string => typeof u === 'string' && Boolean(u)).slice(0, 5)
            : []
          const synced = src['syncedAt']
          const updatedOn =
            typeof synced === 'string' ? synced.slice(0, 10) : synced ? String(synced).slice(0, 10) : null
          onRow({ slug, updatedOn, images })
        }

        const last = hits[hits.length - 1]
        searchAfter = last?.sort
        if (!searchAfter) break
      }
    } finally {
      await this.client.closePointInTime({ id: pit.id })
    }
  }

  /**
   * Find all listings indexed for a given address slug.
   * Returns them sorted by soldDate desc (most recent sold first), active first.
   */
  async findBySlug(slug: string): Promise<object[]> {
    if (!await this.isAvailable()) return []
    const result = await this.client.search({
      index: LISTINGS_INDEX,
      query: {
        bool: {
          must: [{ term: { slug } }],
          must_not: [
            { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
            { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
            EXCLUDED_STYLE_MUST_NOT,
            COMMERCIAL_MUST_NOT,
          ],
        },
      },
      sort: [
        { status: { order: 'asc' } },        // 'A' before 'U'
        { soldDate: { order: 'desc', missing: '_last' } }
      ],
      size: 50
    })

    return result.hits.hits.map((hit) => hit._source as object)
  }

  /**
   * Server-side price histogram via ES `range` aggregation (`size: 0`).
   * Returns null when ES is unavailable or the query fails — callers fall back.
   */
  async priceHistogram(
    filters: Record<string, unknown>,
    ranges: Array<{ min: number; max: number | null }>,
    clubNeighborhoods: string[] = []
  ): Promise<{
    buckets: Array<{ min: number; max: number | null; count: number }>
    total: number
  } | null> {
    if (!(await this.ensureHistogramMappings())) return null

    const esRanges = ranges.map((r, i) => {
      const keyed: { key: string; from: number; to?: number } = {
        key: `b${i}`,
        from: r.min,
      }
      // ES `to` is exclusive; our inclusive max = nextStop-1 → use max+1.
      if (r.max != null) keyed.to = r.max + 1
      return keyed
    })

    try {
      const result = await this.client.search({
        index: LISTINGS_INDEX,
        size: 0,
        track_total_hits: true,
        query: this.buildHistogramQuery(filters, clubNeighborhoods),
        aggs: {
          price_histogram: {
            range: {
              field: 'listPrice',
              ranges: esRanges,
            },
          },
        },
      })

      const agg = result.aggregations?.['price_histogram'] as
        | { buckets?: Array<{ key: string; doc_count: number }> }
        | undefined
      const byKey = new Map(
        (agg?.buckets ?? []).map((b) => [b.key, b.doc_count] as const)
      )
      const total =
        typeof result.hits.total === 'number'
          ? result.hits.total
          : (result.hits.total?.value ?? 0)

      return {
        total,
        buckets: ranges.map((r, i) => ({
          min: r.min,
          max: r.max,
          count: byKey.get(`b${i}`) ?? 0,
        })),
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] priceHistogram failed:', msg)
      return null
    }
  }

  private _searchMappingsReady = false

  /**
   * Mappings for the fields the results list and search bar read. Card-only
   * objects are stored, not indexed, so they add no mapped fields.
   */
  async ensureSearchMappings(): Promise<boolean> {
    if (this._searchMappingsReady) return true
    if (!(await this.ensureHistogramMappings())) return false
    try {
      const stored = { type: 'object' as const, enabled: false }
      await this.client.indices.putMapping({
        index: LISTINGS_INDEX,
        properties: {
          docVersion: { type: 'integer' },
          docHash: { type: 'keyword', index: false },
          sqftNum: { type: 'float' },
          fullBaths: { type: 'float' },
          yearBuiltNum: { type: 'integer' },
          lotSqft: { type: 'float' },
          garageSpaces: { type: 'float' },
          parkingSpaces: { type: 'float' },
          poolPrivate: { type: 'keyword' },
          waterfrontYN: { type: 'keyword' },
          propertySubType: { type: 'keyword' },
          rawPropertyType: { type: 'keyword' },
          openHouseDates: { type: 'date' },
          lastPriceChangeType: { type: 'keyword' },
          lastPriceChangeDate: { type: 'date' },
          internetDisplay: { type: 'keyword' },
          updatedOn: { type: 'date' },
          listingEntryDate: { type: 'date' },
          originalPrice: { type: 'float' },
          imagesScore: { type: 'float', index: false },
          openHouse: stored,
          listPriceLog: stored,
          estimate: stored,
          lot: stored,
          agents: stored,
          permissions: stored,
          duplicates: stored,
          raw: stored,
          imageInsights: stored,
          // More Filters (docVersion 5): raw MLS strings, HOA fee per month.
          rawq: {
            properties: Object.fromEntries(ES_FILTER_RAW_FIELDS.map((f) => [f, { type: 'keyword' }])),
          },
          hoaFeeNum: { type: 'float' },
          hoaMonthly: { type: 'float' },
        },
      })
      this._searchMappingsReady = true
      return true
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] putMapping(search) failed:', msg)
      return false
    }
  }

  private _searchReady = new Map<number, { ok: boolean; at: number }>()

  /**
   * True when nearly every active doc carries the card fields (docVersion 2).
   * Until a full copy has run, the results list stays on Repliers.
   */
  async searchReady(minDocVersion = CARD_DOC_VERSION): Promise<boolean> {
    const now = Date.now()
    const cached = this._searchReady.get(minDocVersion)
    if (cached && now - cached.at < 10 * 60 * 1000) {
      return cached.ok
    }
    let ok = false
    try {
      if (await this.ensureSearchMappings()) {
        const [all, current] = await Promise.all([
          this.client.count({ index: LISTINGS_INDEX, query: { term: { status: 'A' } } }),
          this.client.count({
            index: LISTINGS_INDEX,
            query: {
              bool: {
                filter: [
                  { term: { status: 'A' } },
                  { range: { docVersion: { gte: minDocVersion } } },
                ],
              },
            },
          }),
        ])
        ok = all.count > 50_000 && current.count >= all.count * 0.99
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] searchReady failed:', msg)
    }
    this._searchReady.set(minDocVersion, { ok, at: now })
    return ok
  }

  /**
   * One results page in Repliers' response shape, or null to use Repliers.
   */
  async searchListings(
    plan: EsSearchPlan,
    clubNeighborhoods: string[] = []
  ): Promise<{ page: number; numPages: number; pageSize: number; count: number; listings: object[] } | null> {
    if (!(await this.searchReady(plan.minDocVersion))) return null
    try {
      const result = await this.client.search({
        index: LISTINGS_INDEX,
        from: plan.size ? plan.from : 0,
        size: plan.size,
        track_total_hits: true,
        query: this.buildHistogramQuery(plan.filters, clubNeighborhoods),
        sort: plan.sort as never,
        _source_excludes: ['history', ...[...ES_INTERNAL_FIELDS].filter((f) => f !== 'location')],
      })
      const count =
        typeof result.hits.total === 'number'
          ? result.hits.total
          : (result.hits.total?.value ?? 0)
      const pageSize = plan.size
      return {
        page: pageSize ? Math.floor(plan.from / pageSize) + 1 : 1,
        numPages: pageSize ? Math.ceil(count / pageSize) : 1,
        pageSize,
        count,
        listings: result.hits.hits
          .map((hit) => esDocToListing(hit._source as Record<string, unknown>))
          .filter((l): l is Record<string, unknown> => l != null),
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] searchListings failed:', msg)
      return null
    }
  }

  /** Active docs per docVersion, to see how far a full copy got. */
  async activeDocVersions(): Promise<{ active: number; byVersion: Record<string, number> } | null> {
    if (!await this.isAvailable()) return null
    const result = await this.client.search({
      index: LISTINGS_INDEX,
      size: 0,
      track_total_hits: true,
      query: { term: { status: 'A' } },
      aggs: { v: { terms: { field: 'docVersion', missing: 0, size: 20 } } },
    })
    const total = typeof result.hits.total === 'number' ? result.hits.total : (result.hits.total?.value ?? 0)
    const buckets = (result.aggregations?.['v'] as { buckets?: Array<{ key: number; doc_count: number }> })?.buckets ?? []
    return { active: total, byVersion: Object.fromEntries(buckets.map((b) => [String(b.key), b.doc_count])) }
  }

  /** Active docs written before the current docVersion, by board (up to 10k). */
  async staleActiveListings(): Promise<Array<{ mlsNumber: string; boardId: number }> | null> {
    if (!await this.isAvailable()) return null
    const result = await this.client.search({
      index: LISTINGS_INDEX,
      size: 10_000,
      query: {
        bool: {
          filter: [{ term: { status: 'A' } }],
          must_not: [{ range: { docVersion: { gte: SEARCH_DOC_VERSION } } }],
        },
      },
      _source: ['mlsNumber', 'boardId'],
    })
    return result.hits.hits
      .map((hit) => hit._source as { mlsNumber?: string; boardId?: number } | undefined)
      .filter((d): d is { mlsNumber: string; boardId: number } => Boolean(d?.mlsNumber && d.boardId))
  }

  /**
   * Search-bar address lookup: every typed word must match the street
   * number, direction, street name, unit, city, ZIP or MLS number.
   */
  async typeahead(q: string, limit = 10): Promise<object[] | null> {
    const tokens = typeaheadTokens(q)
    if (!tokens.length) return []
    // Older docs lack permissions / seller flags; wait for the full copy.
    if (!(await this.searchReady())) return null
    const visible = this.buildHistogramQuery({}, []) as { bool: Record<string, unknown> }
    try {
      const result = await this.client.search({
        index: LISTINGS_INDEX,
        size: Math.min(Math.max(limit, 1), 50),
        query: {
          bool: {
            ...visible.bool,
            // Off-market rows have no list price filter to pass.
            filter: [],
            must: tokens.map(typeaheadTokenQuery),
          },
        },
        sort: [
          { _score: { order: 'desc' } },
          { listingEntryDate: { order: 'desc', missing: '_last' } },
        ] as never,
        _source: ['mlsNumber', 'boardId', 'address', 'listPrice', 'soldPrice', 'soldDate', 'lastStatus', 'status', 'standardStatus', 'type', 'permissions', 'location'],
      })
      return result.hits.hits
        .map((hit) => esDocToListing(hit._source as Record<string, unknown>))
        .filter((l): l is Record<string, unknown> => l != null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[elasticsearch] typeahead failed:', msg)
      return null
    }
  }

  /** Translate Repliers-shaped histogram filters into an ES bool query. */
  private buildHistogramQuery(
    filters: Record<string, unknown>,
    clubNeighborhoods: string[]
  ): object {
    // Single family leaves MLS villas out; Villa takes them in.
    filters = { ...filters }
    applyVillaSubtypeFilter(filters)
    const filterClauses: object[] = [{ exists: { field: 'listPrice' } }]
    const mustNot: object[] = [
      { term: { displayPublic: 'N' } },
      // Seller opted out of internet display (Repliers drops these with
      // displayInternetEntireListing=Y).
      { term: { internetDisplay: 'N' } },
      { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
      EXCLUDED_STYLE_MUST_NOT,
      COMMERCIAL_MUST_NOT,
      // lastStatus is only authoritative when standardStatus is missing. A
      // listing can be standardStatus=Active with a stale lastStatus=Ter;
      // dropping it on lastStatus alone made the ES-backed search page
      // disagree with Repliers (which filters on standardStatus). Mirrors
      // isHiddenOffMarketListing().
      {
        bool: {
          filter: [
            { bool: { must_not: { exists: { field: 'standardStatus' } } } },
            { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
          ],
        },
      },
    ]

    const asStringList = (value: unknown): string[] => {
      if (value == null || value === '') return []
      if (Array.isArray(value)) return value.map(String).filter(Boolean)
      return String(value)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
    const asNumber = (value: unknown): number | null => {
      const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''))
      return Number.isFinite(n) ? n : null
    }

    const classes = esClassValues(filters['class'])
    if (classes?.length) filterClauses.push({ terms: { class: classes } })

    const types = asStringList(filters['type']).map(normalizeListingType)
    if (types.length) filterClauses.push({ terms: { type: types } })

    const statuses = asStringList(filters['status'])
    if (statuses.length) filterClauses.push({ terms: { status: statuses } })

    const boardRaw = filters['boardId']
    if (boardRaw != null) {
      const boards = (Array.isArray(boardRaw) ? boardRaw : [boardRaw])
        .map((b) => Number(b))
        .filter((n) => Number.isFinite(n))
      if (boards.length) filterClauses.push({ terms: { boardId: boards } })
    }

    // Repliers `not:X` values exclude (agent widget: "leave out these cities").
    const includeExclude = (field: string, values: string[], lower = false) => {
      const norm = (v: string) => (lower ? v.toLowerCase() : v)
      const include = values.filter((v) => !v.startsWith('not:')).map(norm)
      const exclude = values.filter((v) => v.startsWith('not:')).map((v) => norm(v.slice(4).trim())).filter(Boolean)
      if (include.length) filterClauses.push({ terms: { [field]: include } })
      if (exclude.length) mustNot.push({ terms: { [field]: exclude } })
    }

    const cities = asStringList(filters['city'])
    if (cities.length) includeExclude('address.city.keyword', cities)

    const neighborhoods = asStringList(filters['neighborhood'])
    if (neighborhoods.length) {
      includeExclude('address.neighborhood', neighborhoods)
    } else if (clubNeighborhoods.length) {
      filterClauses.push({
        terms: { 'address.neighborhood': clubNeighborhoods },
      })
    }

    const zips = asStringList(filters['zip'])
    if (zips.length) includeExclude('address.zip', zips)

    const areas = asStringList(filters['area'])
    if (areas.length) includeExclude('address.area', areas)

    // ── More Filters / agent widget (docVersion 3 fields) ─────────────────
    const range = (field: string, gte: number | string | null, lte: number | string | null) => {
      if (gte == null && lte == null) return
      filterClauses.push({
        range: { [field]: { ...(gte != null ? { gte } : {}), ...(lte != null ? { lte } : {}) } },
      })
    }
    range('sqftNum', asNumber(filters['minSqft']), asNumber(filters['maxSqft']))
    range('yearBuiltNum', asNumber(filters['minYearBuilt']), asNumber(filters['maxYearBuilt']))
    range('lotSqft', asNumber(filters['minLotSizeSqft']), asNumber(filters['maxLotSizeSqft']))
    range('garageSpaces', asNumber(filters['minGarageSpaces']), null)
    range('parkingSpaces', asNumber(filters['minParkingSpaces']), null)
    const asDate = (value: unknown) => (value == null || value === '' ? null : String(value))
    range('listDate', asDate(filters['minListDate']), null)
    range('lastPriceChangeDate', asDate(filters['minPriceChangeDateTime']), null)
    // Any open house date inside the window (range matches one array value).
    range('openHouseDates', asDate(filters['minOpenHouseDate']), asDate(filters['maxOpenHouseDate']))
    const priceChange = asStringList(filters['lastPriceChangeType'])
    if (priceChange.length) filterClauses.push({ terms: { lastPriceChangeType: priceChange } })
    const pool = asStringList(filters['raw.PoolPrivateYN']).map((v) => v.toLowerCase())
    // not:true = blank or No (board 177 leaves No blank).
    if (pool.length && pool.every((v) => v === 'not:true')) mustNot.push({ term: { poolPrivate: 'true' } })
    else if (pool.length) filterClauses.push({ terms: { poolPrivate: pool } })
    const waterfront = asStringList(filters['raw.WaterfrontYN']).map((v) => v.toLowerCase())
    if (waterfront.length) filterClauses.push({ terms: { waterfrontYN: waterfront } })
    const subTypes = asStringList(filters['raw.PropertySubType'])
    if (subTypes.length) includeExclude('propertySubType', subTypes, true)
    const rawTypes = asStringList(filters['raw.PropertyType'])
    if (rawTypes.length) includeExclude('rawPropertyType', rawTypes, true)

    // ── More Filters raw MLS fields (docVersion 5), Repliers semantics ────
    const raw = esRawFieldClauses(filters)
    filterClauses.push(...raw.filter)
    mustNot.push(...raw.mustNot)

    // Board parity (repliers/boardFieldParity.ts): OR of each board's field.
    const branches = Array.isArray(filters['queries']) ? (filters['queries'] as Array<Record<string, unknown>>) : []
    if (branches.length) {
      filterClauses.push({
        bool: {
          should: branches.map((branch) => {
            const clauses = esRawFieldClauses(branch)
            for (const [key, field] of [['minParkingSpaces', 'parkingSpaces'], ['minGarageSpaces', 'garageSpaces']] as const) {
              const min = asNumber(branch[key])
              if (min != null) clauses.filter.push({ range: { [field]: { gte: min } } })
            }
            return { bool: { filter: clauses.filter, must_not: clauses.mustNot } }
          }),
          minimum_should_match: 1,
        },
      })
    }

    // Max HOA is a monthly cap that keeps no-fee homes (repliers/hoaFeeFilter.ts);
    // 0 = no fee and not flagged AssociationYN=true.
    const hoaCap = asNumber(filters['maxMaintenanceFee'])
    if (hoaCap != null) {
      const noFee = {
        bool: {
          should: [
            { bool: { must_not: { exists: { field: 'hoaFeeNum' } } } },
            { term: { hoaFeeNum: 0 } },
          ],
          minimum_should_match: 1,
        },
      }
      if (hoaCap === 0) {
        filterClauses.push(noFee)
        if (!rawValues(filters['raw.AssociationYN']).length) {
          mustNot.push({ term: { 'rawq.AssociationYN': { value: 'true', case_insensitive: true } } })
        }
      } else {
        filterClauses.push({
          bool: { should: [noFee, { range: { hoaMonthly: { lte: hoaCap } } }], minimum_should_match: 1 },
        })
      }
    }

    const minPrice = asNumber(filters['minPrice'])
    if (minPrice != null) {
      filterClauses.push({ range: { listPrice: { gte: minPrice } } })
    }
    const maxPrice = asNumber(filters['maxPrice'])
    if (maxPrice != null) {
      filterClauses.push({ range: { listPrice: { lte: maxPrice } } })
    }

    const minBeds = asNumber(filters['minBeds'])
    if (minBeds != null) {
      filterClauses.push({
        range: { 'details.numBedrooms': { gte: minBeds } },
      })
    }
    const maxBeds = asNumber(filters['maxBeds'])
    if (maxBeds != null) {
      filterClauses.push({
        range: { 'details.numBedrooms': { lte: maxBeds } },
      })
    }
    // Exact-bed searches send maxBedsPlus=0: no den / plus rooms.
    const maxBedsPlus = asNumber(filters['maxBedsPlus'])
    if (maxBedsPlus != null) {
      filterClauses.push({
        bool: {
          should: [
            { range: { 'details.numBedroomsPlus': { lte: maxBedsPlus } } },
            { bool: { must_not: { exists: { field: 'details.numBedroomsPlus' } } } },
          ],
          minimum_should_match: 1,
        },
      })
    }

    // Full baths, as the listings service sends it to Repliers: raw.BathroomsFull
    // minus lower counts, which also drops homes with no value
    // (Weston 2+: Repliers 518 of 570, 31 have none).
    const minBaths = asNumber(filters['minBaths'])
    if (minBaths != null && minBaths > 0) {
      filterClauses.push({ range: { fullBaths: { gte: Math.floor(minBaths) } } })
    }

    const propertyTypes = asStringList(filters['propertyType'])
    if (propertyTypes.length) {
      filterClauses.push({
        terms: { 'details.propertyType': propertyTypes },
      })
    }

    // Home-type chips (Villas, Condos, …) map to Repliers `style`, not propertyType.
    // Repliers uses `not:StyleName` for exclusions — the frontend always appends
    // those (Timeshare/Cabana/…). Treat `not:` as must_not; never terms-match them.
    const styles = asStringList(filters['style'])
    const styleInclude = styles.filter((s) => !s.toLowerCase().startsWith('not:'))
    const styleExclude = styles
      .filter((s) => s.toLowerCase().startsWith('not:'))
      .map((s) => s.slice(4).trim())
      .filter(Boolean)
    if (styleInclude.length) {
      filterClauses.push({
        terms: { 'details.style.keyword': styleInclude },
      })
    }
    if (styleExclude.length) {
      mustNot.push({
        terms: { 'details.style.keyword': styleExclude },
      })
    }

    // RESO standardStatus from the client (Active / Pending / …). Most legacy
    // docs have null standardStatus — keep those unless an explicit list is sent.
    const standardStatuses = asStringList(filters['standardStatus'])
    if (standardStatuses.length) {
      filterClauses.push({
        bool: {
          should: [
            { terms: { standardStatus: standardStatuses } },
            { bool: { must_not: { exists: { field: 'standardStatus' } } } },
          ],
          minimum_should_match: 1,
        },
      })
    }

    const geo = this.geoFilterFromMap(filters['map'])
    if (geo) filterClauses.push(geo)

    return {
      bool: {
        filter: filterClauses,
        must_not: mustNot,
        should: [
          { bool: { must_not: { exists: { field: 'standardStatus' } } } },
          { terms: { standardStatus: [...PUBLIC_STANDARD_STATUSES] } },
        ],
        minimum_should_match: 1,
      },
    }
  }

  private geoFilterFromMap(mapValue: unknown): object | null {
    const rings = parseRepliersMap(mapValue)
    if (!rings.length) return null

    const ringToPolygon = (ring: Ring): object => ({
      geo_polygon: {
        location: {
          points: ring.slice(0, -1).map(([lng, lat]) => ({
            lat,
            lon: lng,
          })),
        },
      },
    })

    if (rings.length === 1) {
      const ring = rings[0]!
      const bbox = ringBoundingBox(ring)
      // Viewport rectangles → cheaper bounding box; freehand stays polygon.
      if (bbox && isAxisAlignedRectangle(ring)) {
        return {
          geo_bounding_box: {
            location: {
              top_left: { lat: bbox.maxLat, lon: bbox.minLng },
              bottom_right: { lat: bbox.minLat, lon: bbox.maxLng },
            },
          },
        }
      }
      return ringToPolygon(ring)
    }

    return {
      bool: {
        should: rings.map(ringToPolygon),
        minimum_should_match: 1,
      },
    }
  }
}

function ringBoundingBox(ring: Ring): {
  minLng: number
  maxLng: number
  minLat: number
  maxLat: number
} | null {
  let minLng = Infinity
  let maxLng = -Infinity
  let minLat = Infinity
  let maxLat = -Infinity
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  if (![minLng, maxLng, minLat, maxLat].every(Number.isFinite)) return null
  return { minLng, maxLng, minLat, maxLat }
}

/** True when the ring is (approx) a closed axis-aligned rectangle. */
function isAxisAlignedRectangle(ring: Ring): boolean {
  const unique = ring.slice(0, -1)
  if (unique.length < 4 || unique.length > 5) return false
  const lngs = new Set(unique.map(([lng]) => lng))
  const lats = new Set(unique.map(([, lat]) => lat))
  return lngs.size === 2 && lats.size === 2
}

/**
 * Repliers search params often use lowercase `sale`/`lease`, but indexed
 * listing documents store capitalized `Sale`/`Lease` (keyword, case-sensitive).
 */
function normalizeListingType(value: string): string {
  const key = value.trim().toLowerCase()
  if (key === 'sale') return 'Sale'
  if (key === 'lease' || key === 'rent') return 'Lease'
  return value
}

/** Shape an ES listing doc into the sparse Property object the map expects. */
function esDocToMapPin(src: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!src?.['mlsNumber']) return null
  const loc = src['location'] as { lat?: number; lon?: number } | undefined
  const lat = loc?.lat
  const lon = loc?.lon
  if (typeof lat !== 'number' || typeof lon !== 'number') return null

  const details = (src['details'] as Record<string, unknown> | undefined) || {}
  const address = (src['address'] as Record<string, unknown> | undefined) || {}
  const timestamps = (src['timestamps'] as Record<string, unknown> | undefined) || {}
  const images = Array.isArray(src['images']) ? src['images'].slice(0, 1) : []

  return {
    mlsNumber: src['mlsNumber'],
    boardId: src['boardId'],
    status: src['status'],
    lastStatus: src['lastStatus'],
    // Omit null/empty — most legacy docs store explicit null. Frontend
    // visibility treats null like missing (`!= null`), but omitting keeps
    // payloads aligned with Repliers (which never sends null).
    ...(typeof src['standardStatus'] === 'string' && src['standardStatus']
      ? { standardStatus: src['standardStatus'] }
      : {}),
    listPrice: src['listPrice'],
    listDate: src['listDate'],
    type: src['type'],
    class: src['class'],
    map: { latitude: lat, longitude: lon },
    address: {
      streetNumber: address['streetNumber'],
      streetName: address['streetName'],
      streetSuffix: address['streetSuffix'],
      streetDirection: address['streetDirection'],
      streetDirectionPrefix: address['streetDirectionPrefix'],
      unitNumber: address['unitNumber'],
      city: address['city'],
      state: address['state'],
      zip: address['zip'],
      area: address['area'],
      neighborhood: address['neighborhood'],
    },
    details: {
      propertyType: details['propertyType'],
      style: details['style'],
      swimmingPool: details['swimmingPool'],
      numBedrooms: details['numBedrooms'],
      numBedroomsPlus: details['numBedroomsPlus'],
      numBathrooms: details['numBathrooms'],
      numBathroomsHalf: details['numBathroomsHalf'],
      sqft: details['sqft'],
    },
    images,
    timestamps: {
      listingEntryDate: timestamps['listingEntryDate'],
      photosUpdated: timestamps['photosUpdated'],
      soldDate: timestamps['soldDate'],
    },
  }
}


/**
 * Repliers raw.* filter semantics on the copy's rawq fields: plain = exact,
 * `contains:` = substring, `not:` = exclude, `notContains:` = exclude substring;
 * values OR unless operator=and:raw.<field>.
 */
function esRawFieldClauses(filters: Record<string, unknown>): { filter: object[]; mustNot: object[] } {
  const filter: object[] = []
  const mustNot: object[] = []
  const operators = filters['operator']
  const opList = Array.isArray(operators) ? operators.map(String) : operators == null || operators === '' ? [] : String(operators).split(',')
  const andFields = new Set(opList.map((op) => op.trim().replace(/^and:/, '')))
  const wildcardEscape = (v: string) => v.replace(/[\\*?]/g, (c) => `\\${c}`)
  for (const name of ES_FILTER_RAW_FIELDS) {
    const values = rawValues(filters[`raw.${name}`])
    if (!values.length) continue
    const field = `rawq.${name}`
    const exact = (v: string) => ({ term: { [field]: { value: v, case_insensitive: true } } })
    const contains = (v: string) => ({
      wildcard: { [field]: { value: `*${wildcardEscape(v)}*`, case_insensitive: true } },
    })
    const include: object[] = []
    const exclude: object[] = []
    for (const v of values) {
      if (v.startsWith('contains:')) include.push(contains(v.slice(9)))
      else if (v.startsWith('notContains:')) exclude.push(contains(v.slice(12)))
      else if (v === 'not:null') include.push({ exists: { field } })
      else if (v.startsWith('not:')) exclude.push(exact(v.slice(4)))
      else include.push(exact(v))
    }
    if (andFields.has(`raw.${name}`)) filter.push(...include)
    else if (include.length) filter.push({ bool: { should: include, minimum_should_match: 1 } })
    mustNot.push(...exclude)
  }
  return { filter, mustNot }
}

/** Bump when toDoc gains fields the results list depends on. */
export const SEARCH_DOC_VERSION = PARITY_DOC_VERSION
/** Docs from this version on carry the card fields plain searches read. */
const CARD_DOC_VERSION = 4

/** MLS AssociationFeeFrequency → months, as repliers/hoaFeeFilter.ts. */
const HOA_FEE_PERIOD_MONTHS: Record<string, number> = { Quarterly: 3, SemiAnnually: 6, Annually: 12 }

/** Card / scrubber fields stored so a results page needs no Repliers call. */
function searchCardFields(listing: RplListingsSingle): Record<string, unknown> {
  const src = listing as unknown as Record<string, unknown>
  const rawSrc = (src['raw'] as Record<string, unknown> | undefined) ?? {}
  const raw: Record<string, unknown> = {}
  for (const key of ES_STORED_RAW_FIELDS) {
    if (rawSrc[key] !== undefined && rawSrc[key] !== null) raw[key] = rawSrc[key]
  }
  const timestamps = (src['timestamps'] as Record<string, unknown> | undefined) ?? {}
  const pick = (key: string) => (src[key] === undefined ? null : src[key])
  const details = (src['details'] as Record<string, unknown> | undefined) ?? {}
  const lot = (src['lot'] as Record<string, unknown> | undefined) ?? {}
  const numberOrNull = (value: unknown): number | null => {
    if (value == null || value === '') return null
    const n = Number(String(value).replace(/,/g, ''))
    return Number.isFinite(n) ? n : null
  }
  // Repliers' lot-size filter reads acres first (0.23 ac = 10,019 sq ft beats
  // a 9,912 size), else lot.size. Matched 127/280 Weston counts at 10,000.
  const acres = numberOrNull(lot['acres'])
  const lotSqft = acres ? acres * 43_560 : numberOrNull(lot['size'])
  const openHouseDates = (Array.isArray(src['openHouse']) ? src['openHouse'] : [])
    .map((o) => (o && typeof o === 'object' ? (o as Record<string, unknown>)['date'] : null))
    .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d))
  // "Price Recently Reduced" = the latest price change is a decrease.
  const priceLog = (Array.isArray(src['listPriceLog']) ? src['listPriceLog'] : [])
    .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
    .sort((a, b) => String(b['updatedOn'] ?? '').localeCompare(String(a['updatedOn'] ?? '')))
  const lastChange = priceLog[0]
  // Only the AI quality labels (card condition tag), not per-photo data.
  const qualitative = (src['imageInsights'] as { summary?: { quality?: { qualitative?: unknown } } } | undefined)
    ?.summary?.quality?.qualitative
  const lowerOrNull = (value: unknown) =>
    value == null || value === '' ? null : String(value).toLowerCase()
  const rawq: Record<string, string> = {}
  for (const key of ES_FILTER_RAW_FIELDS) {
    if (rawSrc[key] != null && rawSrc[key] !== '') rawq[key] = String(rawSrc[key])
  }
  const hoaFeeNum = numberOrNull(rawSrc['AssociationFee'])
  const hoaMonths = HOA_FEE_PERIOD_MONTHS[String(rawSrc['AssociationFeeFrequency'] ?? '')] ?? 1
  return {
    docVersion: SEARCH_DOC_VERSION,
    imageInsights: qualitative ? { summary: { quality: { qualitative } } } : null,
    sqftNum: numberOrNull(details['sqft']),
    fullBaths: numberOrNull(rawSrc['BathroomsFull']),
    yearBuiltNum: numberOrNull(details['yearBuilt']),
    lotSqft,
    garageSpaces: numberOrNull(details['numGarageSpaces']),
    parkingSpaces: numberOrNull(details['numParkingSpaces']),
    poolPrivate: lowerOrNull(rawSrc['PoolPrivateYN']),
    waterfrontYN: lowerOrNull(rawSrc['WaterfrontYN']),
    propertySubType: lowerOrNull(rawSrc['PropertySubType']),
    rawPropertyType: lowerOrNull(rawSrc['PropertyType']),
    openHouseDates,
    lastPriceChangeType: lowerOrNull(lastChange?.['type']),
    lastPriceChangeDate: lastChange?.['updatedOn'] || null,
    internetDisplay: isInternetDisplayOptedOut(src as never) ? 'N' : 'Y',
    listingEntryDate: timestamps['listingEntryDate'] || null,
    updatedOn: pick('updatedOn'),
    originalPrice: src['originalPrice'] != null ? parseFloat(String(src['originalPrice'])) || null : null,
    imagesScore: Array.isArray(src['imagesScore']) ? src['imagesScore'] : null,
    openHouse: pick('openHouse'),
    listPriceLog: pick('listPriceLog'),
    estimate: pick('estimate'),
    lot: pick('lot'),
    agents: pick('agents'),
    permissions: pick('permissions'),
    duplicates: pick('duplicates'),
    raw,
    rawq,
    hoaFeeNum,
    hoaMonthly: hoaFeeNum == null ? null : hoaFeeNum / hoaMonths,
  }
}

/**
 * Fingerprint of an ES listing doc, ignoring when it was copied. Same hash =
 * nothing a page or filter reads has changed, so the write can be skipped.
 */
export function listingDocHash(doc: Record<string, unknown>): string {
  const { syncedAt: _syncedAt, docHash: _docHash, ...rest } = doc
  return createHash('sha1').update(JSON.stringify(rest)).digest('hex')
}

/** Fields the index adds for querying; never part of a listing response. */
const ES_INTERNAL_FIELDS = new Set([
  'location', 'slug', 'syncedAt', 'docVersion', 'docHash', 'internetDisplay', 'listingEntryDate',
  'displayPublic', 'sqftNum', 'fullBaths', 'yearBuiltNum', 'lotSqft', 'garageSpaces', 'parkingSpaces',
  'poolPrivate', 'waterfrontYN', 'propertySubType', 'rawPropertyType', 'openHouseDates',
  'lastPriceChangeType', 'lastPriceChangeDate', 'rawq', 'hoaFeeNum', 'hoaMonthly',
])

/** ES doc → Repliers listing shape (map instead of geo_point, no nulls). */
export function esDocToListing(src: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!src?.['mlsNumber']) return null
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(src)) {
    if (value === null || value === undefined) continue
    if (ES_INTERNAL_FIELDS.has(key)) continue
    out[key] = value
  }
  const loc = src['location'] as { lat?: number; lon?: number } | undefined
  if (typeof loc?.lat === 'number' && typeof loc?.lon === 'number') {
    out['map'] = { latitude: loc.lat, longitude: loc.lon }
  }
  if (out['raw'] && typeof out['raw'] === 'object' && !Object.keys(out['raw'] as object).length) {
    delete out['raw']
  }
  return out
}

const DIRECTION_WORDS: Record<string, string> = {
  north: 'N', south: 'S', east: 'E', west: 'W',
  northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW',
  n: 'N', s: 'S', e: 'E', w: 'W', ne: 'NE', nw: 'NW', se: 'SE', sw: 'SW',
}

/**
 * Words a visitor types that no indexed address part holds as typed
 * ("St", "Avenue", "FL"). Requiring them would return nothing.
 */
const TYPEAHEAD_SKIP_WORDS = new Set([
  'st', 'street', 'ave', 'av', 'avenue', 'rd', 'road', 'dr', 'drive', 'ln', 'lane',
  'blvd', 'boulevard', 'ct', 'court', 'ter', 'terr', 'terrace', 'way', 'pl', 'place',
  'cir', 'circle', 'pkwy', 'parkway', 'hwy', 'highway', 'trl', 'trail', 'cv', 'cove',
  'apt', 'unit', 'ste', 'suite', 'fl', 'florida',
])

export function typeaheadTokens(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[#,]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/\.$/, ''))
    .filter((t) => t && !TYPEAHEAD_SKIP_WORDS.has(t))
    .slice(0, 8)
}

/** One typed word: any address part, unit, ZIP or MLS number may match it. */
export function typeaheadTokenQuery(token: string): object {
  const should: object[] = [
    { term: { 'address.streetNumber': { value: token, boost: 3 } } },
    // "125" finds "125th"; "coqu" finds "Coquina".
    { prefix: { 'address.streetName': { value: token } } },
    { prefix: { 'address.city': { value: token } } },
    { term: { 'address.unitNumber': { value: token, case_insensitive: true } } },
    { prefix: { 'address.zip': { value: token } } },
    { prefix: { mlsNumber: { value: token, case_insensitive: true, boost: 3 } } },
  ]
  const direction = DIRECTION_WORDS[token]
  if (direction) {
    should.push({ term: { 'address.streetDirectionPrefix': direction } })
    should.push({ term: { 'address.streetDirection': direction } })
  }
  return { bool: { should, minimum_should_match: 1 } }
}
