import type { Client } from '@elastic/elasticsearch';
import type { RplListingsSingle } from '../repliers/listings.js';
export declare const LISTINGS_INDEX = "listings";
/** True when a listing must not appear in public discovery (sitemap / search index). */
export declare function isHiddenOffMarketListing(listing: RplListingsSingle): boolean;
/**
 * Derive the permanent address slug — mirrors generateStaticPropertyUrl in the frontend.
 * Format: {streetNumber}-[direction]-{streetName}-{streetSuffix}-[unitNumber]-{city}-{state}-{zip}
 *
 * streetDirectionPrefix (e.g. "SW" for "1500 SW 15th Street") is included
 * between the street number and name when present, matching the frontend logic.
 */
export declare function deriveSlug(listing: RplListingsSingle): string | null;
export declare class ElasticsearchListingsService {
    private client;
    constructor(client: Client);
    private _available;
    private _lastProbeAt;
    private readonly _probeIntervalMs;
    private isAvailable;
    ensureIndex(): Promise<void>;
    deleteListing(mlsNumber: string, boardId: number): Promise<void>;
    private toDoc;
    /**
     * Ensure `location` geo_point exists on an already-created index
     * (ensureIndex is a no-op when the index already exists).
     */
    ensureHistogramMappings(): Promise<boolean>;
    /**
     * Sparse map pins from the ES geo index — no Repliers round-trip.
     * Returns null when ES is down so callers can fall back.
     */
    searchMapPins(filters: Record<string, unknown>, limit?: number, clubNeighborhoods?: string[]): Promise<{
        listings: object[];
        count: number;
    } | null>;
    upsertListing(listing: RplListingsSingle, boardId: number): Promise<void>;
    bulkUpsert(listings: Array<RplListingsSingle & {
        boardId: number;
    }>): Promise<{
        indexed: number;
        skipped: number;
    }>;
    /**
     * Return a paginated list of all indexed slugs for sitemap generation.
     * Uses sort-based pagination for stable, efficient traversal.
     *
     * @param allowedNeighborhoods  When non-empty (club-communities-only tenant),
     *   only slugs whose `address.neighborhood` is in this set are returned.
     *   Listings with no neighborhood field are also included (conservative —
     *   avoids dropping valid club listings with sparse address data).
     */
    getAllSlugs(page: number, limit: number, allowedNeighborhoods?: string[]): Promise<{
        slugs: Array<{
            slug: string;
            syncedAt: string;
        }>;
        total: number;
    }>;
    /**
     * SEO 2.3 — stable PIT + search_after walk of indexable active sale rows.
     */
    forEachSitemapRow(onRow: (row: {
        slug: string;
        updatedOn: string | null;
        images: string[];
    }) => void, allowedNeighborhoods?: string[]): Promise<void>;
    /**
     * Find all listings indexed for a given address slug.
     * Returns them sorted by soldDate desc (most recent sold first), active first.
     */
    findBySlug(slug: string): Promise<object[]>;
    /**
     * Server-side price histogram via ES `range` aggregation (`size: 0`).
     * Returns null when ES is unavailable or the query fails — callers fall back.
     */
    priceHistogram(filters: Record<string, unknown>, ranges: Array<{
        min: number;
        max: number | null;
    }>, clubNeighborhoods?: string[]): Promise<{
        buckets: Array<{
            min: number;
            max: number | null;
            count: number;
        }>;
        total: number;
    } | null>;
    /** Translate Repliers-shaped histogram filters into an ES bool query. */
    private buildHistogramQuery;
    private geoFilterFromMap;
}
//# sourceMappingURL=listings.d.ts.map