import { BlogRepository } from '../repository/blogs.js';
export type RelatedPageType = 'city' | 'city_subtype' | 'neighborhood' | 'zip' | 'property_type' | 'search';
export interface RelatedFetchOpts {
    pageType: RelatedPageType;
    city?: string;
    citySlug?: string;
    subtype?: string;
    neighborhood?: string;
    zip?: string;
    county?: string;
    countySlug?: string;
    propertyType?: string;
    limit?: number;
}
export interface BlogPostSummary {
    id: string;
    slug: string;
    title: string;
    description: string;
    featured_image_url: string | null;
    tags: string[];
    published_at: Date | null;
    score: number;
}
export declare class RelatedBlogPostsService {
    private blogRepo;
    private cache;
    constructor(blogRepo: BlogRepository);
    findForPage(opts: RelatedFetchOpts): Promise<BlogPostSummary[]>;
    /**
     * Score a blog by tag-match quality.
     * Score = sum of weights of matching preference tags.
     * Multi-tag conjunctions (e.g. 'boca-raton-condos') are checked first; if
     * matched, that high-specificity weight dominates.
     */
    private scoreBlog;
    private toSummary;
    /** Test/admin helper to clear the in-memory cache. */
    clearCache(): void;
}
//# sourceMappingURL=relatedBlogPosts.d.ts.map