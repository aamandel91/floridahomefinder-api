import mongoose, { Document, Model } from 'mongoose';
import type { IRepliersFilters } from './Area.js';
import type { ClubMembershipRequired, ClubMembershipType } from '../types/club.js';
import type { ClubAmenityDetail, ClubDocument, ClubFaq, ClubFeeRow, ClubGalleryImage, ClubHeroMedia, ClubHighlight, ClubKeyFacts, ClubNearbyPlace, ClubProsCons, ClubSchool, ClubSubPage, ClubVideo } from '../types/clubContent.js';
export type ClubStatus = 'draft' | 'published';
export interface IClub extends Document {
    orgId?: mongoose.Types.ObjectId;
    /** Parent city. Stored as `areaId` for backward compatibility. */
    areaId: mongoose.Types.ObjectId;
    name: string;
    slug: string;
    description?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    amenities: string[];
    boundary?: [number, number][][];
    excludeBoundary?: [number, number][][];
    repliersFilters: IRepliersFilters;
    /** SEO priority tier. 1 = flagship (e.g. Boca West); 2 = secondary; null = unclassified. */
    tier?: 1 | 2 | null;
    featured: boolean;
    orderIndex: number;
    status: ClubStatus;
    membershipRequired?: ClubMembershipRequired;
    membershipType?: ClubMembershipType;
    duesRange?: string;
    metaTitle?: string;
    metaDescription?: string;
    heroMedia?: ClubHeroMedia;
    aiSummary?: string;
    keyFacts?: ClubKeyFacts;
    highlights?: ClubHighlight[];
    videos?: ClubVideo[];
    gallery?: ClubGalleryImage[];
    feeRows?: ClubFeeRow[];
    feesVerifiedOn?: string;
    feesSource?: string;
    amenityDetails?: ClubAmenityDetail[];
    nearbyPlaces?: ClubNearbyPlace[];
    schools?: ClubSchool[];
    faqs?: ClubFaq[];
    prosCons?: ClubProsCons;
    bestFor?: string;
    gateAddress?: string;
    gateCoords?: {
        lat: number;
        lng: number;
    };
    lastReviewedAt?: string;
    sourcesNote?: string;
    documents?: ClubDocument[];
    subPages?: ClubSubPage[];
    createdAt: Date;
    updatedAt: Date;
}
export declare const ClubModel: Model<IClub>;
//# sourceMappingURL=Club.d.ts.map