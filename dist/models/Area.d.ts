import mongoose, { Document, Model } from 'mongoose';
export type AreaStatus = 'draft' | 'published';
export interface IRepliersFilters {
    city?: string[];
    area?: string[];
    neighborhood?: string[];
    zip?: string[];
    map?: [number, number][][];
    minPrice?: number;
    maxPrice?: number;
    minBeds?: number;
    maxBeds?: number;
    minBaths?: number;
    maxBaths?: number;
    class?: string[];
    propertyType?: string[];
    status?: string[];
    sortBy?: string;
}
/**
 * Admin-authored city (formerly "Area").
 *
 * The Mongoose model is registered as BOTH `City` and `Area` on the same
 * schema so existing references keep resolving, but there is exactly one
 * document per city. The collection stays `areas` so no data migration is
 * required — `City` here is the admin-managed city page, while the
 * cron-synced MLS page data lives on `MlsCity` (collection `cities`).
 */
export interface IArea extends Document {
    orgId?: mongoose.Types.ObjectId;
    name: string;
    slug: string;
    county?: string;
    description?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    features: string[];
    boundary?: [number, number][][];
    excludeBoundary?: [number, number][][];
    repliersFilters: IRepliersFilters;
    featured: boolean;
    orderIndex: number;
    status: AreaStatus;
    metaTitle?: string;
    metaDescription?: string;
    createdAt: Date;
    updatedAt: Date;
}
/** Alias — the admin-managed city is the same document as a legacy Area. */
export type IAdminCity = IArea;
declare const AreaSchema: mongoose.Schema<IArea, mongoose.Model<IArea, any, any, any, mongoose.Document<unknown, any, IArea, any, {}> & IArea & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, IArea, mongoose.Document<unknown, {}, mongoose.FlatRecord<IArea>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<IArea> & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}>;
/**
 * Registered once under the legacy name so both `Area` and `City` resolve to
 * the same model instance (Mongoose throws on duplicate model registration).
 */
export declare const AreaModel: Model<IArea>;
/** Admin-managed city — same documents as `AreaModel`. */
export declare const CityModel: Model<IArea>;
export { AreaSchema };
//# sourceMappingURL=Area.d.ts.map