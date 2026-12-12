import mongoose, { Document, Model } from 'mongoose';
export interface IPolygonZone {
    type: 'include' | 'exclude';
    coords: number[][];
}
export interface IMapBounds {
    ne: [number, number];
    sw: [number, number];
}
export type SavedSearchSource = 'site' | 'crm_widget';
export type SavedSearchDeliveryMode = 'repliers' | 'site_batch' | 'site_digest';
export type SavedSearchDeliveryStatus = 'active' | 'completed' | 'paused';
export interface ISavedSearch extends Document {
    userId: mongoose.Types.ObjectId;
    name: string;
    filters: Record<string, unknown>;
    polygons: IPolygonZone[];
    mapBounds?: IMapBounds;
    alertFrequency: string;
    lastAlertedAt?: Date;
    newCount: number;
    /** Repliers searchId when bridged; null/undefined for site-batch-only searches. */
    repliersSearchId?: number;
    /** Who created this search. */
    source: SavedSearchSource;
    /**
     * `repliers` — alerts via Repliers webhooks (≤100 initial matches).
     * `site_batch` — we email up to 100 matching listings per day from a snapshot.
     * `site_digest` — daily new-matches digest (pending queue; no email when empty).
     */
    deliveryMode: SavedSearchDeliveryMode;
    deliveryStatus: SavedSearchDeliveryStatus;
    email?: string;
    suresendPersonId?: string;
    repliersClientId?: number;
    notes?: string;
    /** Total matches when the search was created (estimate). */
    totalMatchCount?: number;
    /** Hash of the search criteria, for idempotent create (client + criteria). */
    criteriaKey?: string;
    /** Remaining MLS numbers to email (FIFO, 100/day). */
    pendingMlsNumbers: string[];
    /** Already emailed MLS numbers (for audit / idempotency). */
    sentMlsNumbers: string[];
    /** MLS numbers from the most recent digest email (for in-app Updates). */
    lastDigestMlsNumbers: string[];
    /** When the most recent digest email was sent. */
    lastDigestAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const SavedSearchModel: Model<ISavedSearch>;
//# sourceMappingURL=SavedSearch.d.ts.map