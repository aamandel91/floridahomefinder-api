/**
 * CRM site-batch saved searches — for filter sets that exceed Repliers'
 * 100 initial-match cap.
 *
 * Flow:
 * 1. Snapshot matching MLS numbers (up to MAX_SNAPSHOT).
 * 2. Email the first BATCH_SIZE immediately (welcome + listings).
 * 3. Daily cron emails the next BATCH_SIZE until the queue is empty.
 */
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type ListingsService from './listings.js';
import type MagicLinkService from './magicLink.js';
import type SendGridService from './sendgrid.js';
import type { CrmListingPreview } from './crmSavedSearchEmail.js';
import type { RplListingsSearchDto } from '../validate/listings.js';
export declare const CRM_BATCH_SIZE = 100;
export declare const CRM_MAX_SNAPSHOT = 2000;
/** Map CRM/widget Filters → Repliers listings search params. */
export declare function filtersToListingsSearchParams(filters: Record<string, unknown>): Partial<RplListingsSearchDto>;
export type CrmBatchCreateInput = {
    email: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phone?: string;
    suresendPersonId?: string;
    repliersClientId: number;
    searchName: string;
    filters: Record<string, unknown>;
    alertFrequency?: string;
    notes?: string;
};
export declare class CrmSavedSearchBatchService {
    private logger;
    private config;
    private listings;
    private sendgrid;
    private magicLink;
    constructor(logger: Logger, config: AppConfig, listings: ListingsService, sendgrid: SendGridService, magicLink: MagicLinkService);
    createAndSendFirstBatch(input: CrmBatchCreateInput): Promise<{
        searchId: string;
        totalMatchCount: number;
        queuedCount: number;
        sentToday: number;
        email: {
            sent: boolean;
            skipped?: string;
        };
        listings: CrmListingPreview[];
    }>;
    /** Daily drip: next 100 listings for each due site-batch search. */
    processDueBatches(limit?: number): Promise<{
        processed: number;
        emailed: number;
        completed: number;
        errors: number;
    }>;
    listForClient(opts: {
        email?: string;
        repliersClientId?: number;
    }): Promise<Array<{
        searchId: string;
        name: string;
        source: 'site_batch';
        deliveryStatus: string;
        totalMatchCount?: number;
        pendingCount: number;
        sentCount: number;
        notificationFrequency?: string;
        filters?: Record<string, unknown>;
        createdAt?: Date;
    }>>;
    deleteForClient(searchId: string, opts: {
        email?: string;
        repliersClientId?: number;
    }): Promise<boolean>;
    private sendNextBatch;
    private snapshotMatches;
    private fetchPreviews;
    private findOrCreateSiteUser;
    private sendBatchEmail;
}
//# sourceMappingURL=crmSavedSearchBatch.d.ts.map