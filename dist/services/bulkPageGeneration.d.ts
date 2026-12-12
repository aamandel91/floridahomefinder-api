import { ContentPagesRepository } from '../repository/contentPages.js';
import { AIContentService } from './aiContent.js';
import { RepliersLocationsService } from './repliersLocations.js';
import type { BulkPageGenerationRequest, BulkPageGenerationResult, CrossProductGenerationRequest, CrossProductGenerationResult } from '../types/aiContent.js';
export declare class BulkPageGenerationService {
    private pagesRepo;
    private aiService;
    private locationsService;
    constructor(pagesRepo: ContentPagesRepository, aiService: AIContentService, locationsService: RepliersLocationsService);
    /**
     * Generate multiple pages in bulk
     */
    generatePages(orgId: bigint, request: BulkPageGenerationRequest): Promise<BulkPageGenerationResult>;
    /**
     * Get data for the selected items based on page type
     */
    private getItemsData;
    /**
     * Get cities data from the Repliers Locations API.
     * Listings live in Repliers — not a local DB — so we fetch the canonical
     * Broward + Palm Beach city list there and match against the IDs the
     * UI passed in.
     */
    private getCitiesData;
    /**
     * Get zip codes data from the Repliers Locations API.
     */
    private getZipCodesData;
    /**
     * Get neighborhoods data from the Repliers Locations API.
     */
    private getNeighborhoodsData;
    /**
     * Get property types data
     */
    private getPropertyTypesData;
    /**
     * Generate a single page
     */
    private generateSinglePage;
    /**
     * Generate one CMS page per (city, subtype) combination.
     *
     * Slug pattern: `{citySlug}/{subtypeSlug}` — must match what
     * SEOCoverageMap reads back from the page list and what the public
     * `[...slugs]` route expects.
     *
     * Idempotent: if a page with the target slug already exists for this
     * org, the combo is reported as `skipped` and not regenerated.
     */
    generateCrossProductPages(orgId: bigint, request: CrossProductGenerationRequest): Promise<CrossProductGenerationResult>;
    /** "single-family-homes" → "Single Family Homes" */
    private titleize;
    /**
     * Apply template to item data
     */
    private applyTemplate;
    /**
     * Generate slug from string
     */
    private slugify;
    /**
     * Preview bulk generation (doesn't create pages)
     */
    previewPages(request: BulkPageGenerationRequest): Promise<Array<{
        title: string;
        slug: string;
    }>>;
}
//# sourceMappingURL=bulkPageGeneration.d.ts.map