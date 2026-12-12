import { Document, Model, Types } from 'mongoose';
export type MergeType = 'strip-phase' | 'strip-section' | 'strip-unit' | 'expand-abbreviation' | 'strip-then-expand' | 'manual';
export type AliasStatus = 'pending' | 'approved' | 'rejected';
export interface ICommunityAlias extends Document {
    cityId: Types.ObjectId;
    citySlug: string;
    cityName: string;
    /** Raw MLS name as it appears in Repliers/City.neighborhoods, e.g. "Country Isles Sec 2" */
    variantName: string;
    /** URL slug, e.g. "country-isles-sec-2" */
    variantSlug: string;
    /** Active listing count for the variant name alone */
    variantListingCount: number;
    /** Resolved canonical display name, e.g. "Country Isles" */
    canonicalName: string;
    /** Canonical URL slug, e.g. "country-isles" */
    canonicalSlug: string;
    /** Active listing count for the canonical name alone */
    canonicalListingCount: number;
    mergeType: MergeType;
    status: AliasStatus;
    /** ISO timestamp of last auto-detection run */
    autoDetectedAt: Date;
    approvedAt?: Date;
    rejectedAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const CommunityAliasModel: Model<ICommunityAlias>;
//# sourceMappingURL=CommunityAlias.d.ts.map