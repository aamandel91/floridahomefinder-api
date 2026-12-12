import type { Club } from '../types/club.js';
export interface ClubPagePreview {
    slug: string;
    status: Club['status'];
    canonicalUrl: string;
    title: string;
    metaDescription: string;
    sectionsVisible: Record<string, boolean>;
    jsonLd: Array<Record<string, unknown>>;
    html: string;
}
export declare function buildClubPagePreview(club: Club, city?: {
    name: string;
    slug: string;
} | null): ClubPagePreview;
//# sourceMappingURL=clubPagePreview.d.ts.map