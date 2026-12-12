import mongoose, { Document, Model } from 'mongoose';
export interface ICityNeighborhoodStats {
    activeCount: number;
    minPrice?: number;
    maxPrice?: number;
    medianPrice?: number;
    avgPricePerSqft?: number;
    minSqft?: number;
    maxSqft?: number;
    minBeds?: number;
    maxBeds?: number;
    avgHoa?: number;
    statsUpdatedAt?: Date;
}
export interface ICityNeighborhood {
    name: string;
    activeCount: number;
    /** SEO priority tier copied from the matching Club document during neighborhood-stats-sync. */
    clubTier?: 1 | 2 | null;
    stats?: ICityNeighborhoodStats;
}
/**
 * Cron-synced MLS city page data (collection `cities`).
 *
 * This is NOT the admin-managed city. Admin-authored city content (hero,
 * guide, boundary, clubs) lives on the `Area`/`City` model in Area.ts
 * (collection `areas`). Both are joined by `slug` when the public /{city}
 * page renders.
 */
export interface ICity extends Document {
    name: string;
    slug: string;
    county: string;
    state: string;
    lat?: number;
    lng?: number;
    listingCount: number;
    listingCountUpdatedAt?: Date;
    /** Zip codes with active listings in this city, pre-calculated by cron. */
    zipCodes: string[];
    /** Neighborhoods with active listing counts, pre-calculated by cron. */
    neighborhoods: ICityNeighborhood[];
    /**
     * Per-subtype active listing counts, keyed by subtype slug.
     * e.g. { 'condos': 412, 'single-family-homes': 87, ... }
     * Only subtypes with count > 0 are guaranteed to be present.
     */
    subTypeCounts: Record<string, number>;
    /**
     * Per-subtype median active list prices, keyed by subtype slug.
     * Populated by city-page-data-sync alongside subTypeCounts.
     */
    subTypeMedianPrices: Record<string, number>;
    /** Timestamp of last full page-data sync (zips + neighborhoods + subtype counts). */
    pageDataUpdatedAt?: Date;
    featured: boolean;
    orderIndex: number;
    status: 'draft' | 'published';
    metaTitle?: string;
    metaDescription?: string;
    createdAt: Date;
    updatedAt: Date;
}
declare const CitySchema: mongoose.Schema<ICity, mongoose.Model<ICity, any, any, any, mongoose.Document<unknown, any, ICity, any, {}> & ICity & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, ICity, mongoose.Document<unknown, {}, mongoose.FlatRecord<ICity>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<ICity> & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}>;
/**
 * The MLS city page-data model. Registered as `MlsCity` so it cannot be
 * confused with the admin-managed `City` (Area.ts).
 */
export declare const MlsCityModel: Model<ICity>;
export { CitySchema as MlsCitySchema };
//# sourceMappingURL=City.d.ts.map