import mongoose, { Document, Model } from 'mongoose';
/**
 * Append-only listing-view log — one document per logged-in property view.
 *
 * This is the single source of truth for view-based lead rules:
 *   - Item 3 repeat views (same listing, per day)
 *   - "Specific Home Interest" (same listing 10+ in 7 days)
 *   - "Browsing New Area" (3+ listings in a zip never viewed before, 60 days)
 *   - "Viewing Rentals" (forRent views)
 *
 * Rules look back at most 60 days; the 180-day TTL keeps "never viewed
 * before" meaningful while bounding the collection.
 */
export interface ILeadViewEvent extends Document {
    userId: mongoose.Types.ObjectId;
    email: string;
    mlsNumber: string;
    /** Zip code of the viewed listing, when the client reported it. */
    zip?: string;
    /** true = rental listing, false = for sale. */
    forRent: boolean;
    /** Human-readable label ("123 Main St, City") for notes. */
    label?: string;
    /** YYYY-MM-DD in America/New_York — the site's market timezone. */
    day: string;
    viewedAt: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const LeadViewEventModel: Model<ILeadViewEvent>;
//# sourceMappingURL=LeadViewEvent.d.ts.map