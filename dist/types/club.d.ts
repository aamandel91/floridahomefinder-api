import type { RepliersFilters } from './area.js';
export type ClubMembershipRequired = 'mandatory' | 'optional' | 'social-required';
export type ClubMembershipType = 'equity' | 'non-equity' | 'member-owned';
import type { ClubAmenityDetail, ClubDocument, ClubFaq, ClubFeeRow, ClubGalleryImage, ClubHeroMedia, ClubHighlight, ClubKeyFacts, ClubNearbyPlace, ClubProsCons, ClubSchool, ClubSubPage, ClubVideo } from './clubContent.js';
export type { ClubAmenityDetail, ClubDocument, ClubFaq, ClubFeeRow, ClubGalleryImage, ClubHeroMedia, ClubHighlight, ClubKeyFacts, ClubNearbyPlace, ClubProsCons, ClubSchool, ClubSubPage, ClubVideo, } from './clubContent.js';
export interface Club {
    id: string;
    orgId?: string;
    /** Parent city id (stored field name is `areaId`). */
    areaId: string;
    /** Alias of `areaId` — present on every formatted Club. */
    cityId: string;
    name: string;
    slug: string;
    /** City slug, resolved when the caller asks for URL-safe linking. */
    citySlug?: string | null;
    description: string | null;
    imageUrl: string | null;
    guideContent: string | null;
    guideTitle: string | null;
    amenities: string[];
    boundary: [number, number][][] | null;
    excludeBoundary: [number, number][][] | null;
    repliersFilters: RepliersFilters;
    /** Admin subdivision-group raw MLS spellings. Not stored on the club document. */
    subdivisionRaws?: string[];
    featured: boolean;
    orderIndex: number;
    status: 'draft' | 'published';
    membershipRequired?: ClubMembershipRequired;
    membershipType?: ClubMembershipType;
    /** SEO priority tier. 1 = flagship; 2 = secondary; null = unclassified. */
    tier?: 1 | 2 | null;
    duesRange?: string;
    metaTitle: string | null;
    metaDescription: string | null;
    createdAt: Date;
    updatedAt: Date;
    /** True when the club has real authored content. */
    hasContent?: boolean;
    heroMedia?: ClubHeroMedia | null;
    aiSummary?: string | null;
    keyFacts?: ClubKeyFacts | null;
    highlights?: ClubHighlight[];
    videos?: ClubVideo[];
    gallery?: ClubGalleryImage[];
    feeRows?: ClubFeeRow[];
    feesVerifiedOn?: string | null;
    feesSource?: string | null;
    amenityDetails?: ClubAmenityDetail[];
    nearbyPlaces?: ClubNearbyPlace[];
    schools?: ClubSchool[];
    faqs?: ClubFaq[];
    prosCons?: ClubProsCons | null;
    bestFor?: string | null;
    gateAddress?: string | null;
    gateCoords?: {
        lat: number;
        lng: number;
    } | null;
    lastReviewedAt?: string | null;
    sourcesNote?: string | null;
    documents?: ClubDocument[];
    subPages?: ClubSubPage[];
}
export interface CreateClubInput {
    areaId: string;
    name: string;
    slug?: string;
    description?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    amenities?: string[];
    boundary?: [number, number][][];
    excludeBoundary?: [number, number][][];
    repliersFilters?: RepliersFilters;
    featured?: boolean;
    orderIndex?: number;
    status?: 'draft' | 'published';
    membershipRequired?: ClubMembershipRequired;
    membershipType?: ClubMembershipType;
    tier?: 1 | 2 | null;
    duesRange?: string;
    metaTitle?: string;
    metaDescription?: string;
    heroMedia?: ClubHeroMedia | null;
    aiSummary?: string | null;
    keyFacts?: ClubKeyFacts | null;
    highlights?: ClubHighlight[];
    videos?: ClubVideo[];
    gallery?: ClubGalleryImage[];
    feeRows?: ClubFeeRow[];
    feesVerifiedOn?: string | null;
    feesSource?: string | null;
    amenityDetails?: ClubAmenityDetail[];
    nearbyPlaces?: ClubNearbyPlace[];
    schools?: ClubSchool[];
    faqs?: ClubFaq[];
    prosCons?: ClubProsCons | null;
    bestFor?: string | null;
    gateAddress?: string | null;
    gateCoords?: {
        lat: number;
        lng: number;
    } | null;
    lastReviewedAt?: string | null;
    sourcesNote?: string | null;
    documents?: ClubDocument[];
    subPages?: ClubSubPage[];
}
export type UpdateClubInput = Partial<Omit<CreateClubInput, 'areaId'>> & {
    areaId?: string;
};
export interface ClubFilters {
    areaId?: string;
    status?: 'draft' | 'published';
    featured?: boolean;
    /** Parent-page gate: published AND has real content. */
    withContentOnly?: boolean;
    limit?: number;
    offset?: number;
}
//# sourceMappingURL=club.d.ts.map