/**
 * Site saved-search daily digest.
 *
 * On create: silently baseline current matches into sentMlsNumbers (no email).
 * Daily cron: discover net-new MLS → pending queue → email up to BATCH_SIZE;
 * remainder carries to the next day. Empty pending → no email.
 */
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { type IPolygonZone, type IMapBounds } from '../models/SavedSearch.js';
import type ListingsService from './listings.js';
import type MagicLinkService from './magicLink.js';
import type SendGridService from './sendgrid.js';
export type SiteDigestCreateInput = {
    /** Recipient email for digests (self or client). */
    email: string;
    name: string;
    filters: Record<string, unknown>;
    polygons?: IPolygonZone[];
    mapBounds?: IMapBounds;
    /** Optional display name / phone when creating a SiteUser for a client. */
    fullName?: string;
    phone?: string;
    /**
     * When set, attach this SiteUser as owner. Otherwise find-or-create by email.
     * Agents saving for a client should omit this and pass the client's email.
     */
    userId?: string;
};
export type SiteDigestApiShape = {
    searchId: string;
    clientId: number;
    name: string;
    notificationFrequency: string;
    deliveryMode: 'site_digest';
    deliveryStatus: string;
    status: boolean;
    type: 'sale' | 'lease';
    class: string[];
    customFilters?: Record<string, unknown>;
    cities?: string[];
    neighborhoods?: string | string[];
    minBeds?: number;
    minBaths?: number;
    minPrice?: number;
    maxPrice?: number;
    minGarageSpaces?: number;
    minParkingSpaces?: number;
    maxMaintenanceFee?: number;
    map?: unknown;
    excludePolygons?: [number, number][][];
    pendingCount: number;
    sentCount: number;
    /** Homes in the most recent digest email. */
    newCount: number;
    lastAlertedAt?: Date;
    lastDigestAt?: Date;
    lastDigestMlsNumbers: string[];
    pendingMlsNumbers: string[];
    totalMatchCount?: number;
    createdAt?: Date;
};
export type SiteDigestUpdatesShape = {
    searchId: string;
    name: string;
    pendingMlsNumbers: string[];
    lastDigestMlsNumbers: string[];
    /** Pending first, then last digest (deduped) — for PropertyCards. */
    updateMlsNumbers: string[];
    newCount: number;
    pendingCount: number;
    lastDigestAt?: Date;
    lastAlertedAt?: Date;
};
export declare function isSiteDigestSearchId(id: string | number): boolean;
export declare class SiteSavedSearchDigestService {
    private logger;
    private config;
    private listings;
    private sendgrid;
    private magicLink;
    constructor(logger: Logger, config: AppConfig, listings: ListingsService, sendgrid: SendGridService, magicLink: MagicLinkService);
    create(input: SiteDigestCreateInput): Promise<SiteDigestApiShape>;
    private findExistingDigest;
    private findOrCreateSiteUser;
    listForUser(userId: string): Promise<SiteDigestApiShape[]>;
    update(searchId: string, userId: string, patch: {
        name?: string;
        deliveryStatus?: 'active' | 'paused';
        criteria?: {
            filters: Record<string, unknown>;
            polygons?: IPolygonZone[];
            mapBounds?: IMapBounds;
        };
    }): Promise<SiteDigestApiShape | null>;
    delete(searchId: string, userId: string): Promise<boolean>;
    getOne(searchId: string, userId: string): Promise<SiteDigestApiShape | null>;
    /** In-app Updates: pending queue + most recent emailed digest MLS numbers. */
    getUpdates(searchId: string, userId: string): Promise<SiteDigestUpdatesShape | null>;
    /** Daily: discover new matches, enqueue, send up to BATCH_SIZE (or skip if empty). */
    processDueDigests(limit?: number): Promise<{
        processed: number;
        emailed: number;
        skippedEmpty: number;
        errors: number;
    }>;
    private processOne;
    private discoverAndEnqueue;
    private snapshotMatches;
    private fetchPreviews;
    private sendDigestEmail;
    private toApiShape;
}
//# sourceMappingURL=siteSavedSearchDigest.d.ts.map