/** Shared nested content shapes for club landing pages. */
export interface ClubHeroMedia {
    type: 'image' | 'video';
    url: string;
    posterUrl?: string;
}
export interface ClubKeyFacts {
    location?: string;
    established?: string;
    developer?: string;
    homesCount?: string;
    neighborhoodsCount?: string;
    homeTypes?: string;
    priceRange?: string;
    membership?: string;
    initiation?: string;
    annualDues?: string;
    hoaFee?: string;
    security?: string;
    golf?: string;
    schools?: string;
}
export interface ClubHighlight {
    title: string;
    subtitle?: string;
}
export interface ClubVideoChapter {
    label: string;
    seconds?: number;
}
export interface ClubVideo {
    url: string;
    title?: string;
    transcript?: string;
    chapters?: ClubVideoChapter[];
}
export interface ClubGalleryImage {
    url: string;
    alt?: string;
    caption?: string;
    album?: string;
}
export interface ClubFeeRow {
    fee: string;
    amount?: string;
    frequency?: string;
    notes?: string;
}
export interface ClubAmenityDetail {
    name: string;
    description?: string;
    imageUrl?: string;
}
export interface ClubNearbyPlace {
    place: string;
    distance?: string;
    drive?: string;
}
export interface ClubSchool {
    level: string;
    name: string;
    rating?: string;
    distance?: string;
}
export interface ClubFaq {
    question: string;
    answer: string;
}
export interface ClubProsCons {
    pros?: string[];
    cons?: string[];
}
export interface ClubDocument {
    id: string;
    title: string;
    url: string;
    category?: string;
    summary?: string;
    fileSize?: string;
    updatedAt?: string;
    access: 'public' | 'gated';
}
export interface ClubSubPage {
    slug: string;
    title: string;
    status: 'draft' | 'published';
    metaTitle?: string;
    metaDescription?: string;
    content: string;
    faqs?: ClubFaq[];
}
//# sourceMappingURL=clubContent.d.ts.map