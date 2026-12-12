import { ContentPagesRepository } from '../repository/contentPages.js';
import type { ContentPage, CreateContentPageInput, UpdateContentPageInput, ContentPageFilters } from '../types/contentPage.js';
export declare class ContentPagesService {
    private pagesRepo;
    constructor(pagesRepo: ContentPagesRepository);
    /**
     * Create a new page
     */
    createPage(orgId: bigint, input: CreateContentPageInput): Promise<ContentPage>;
    /**
     * Update a page
     */
    updatePage(orgId: bigint, id: bigint, input: UpdateContentPageInput): Promise<ContentPage>;
    /**
     * Get page by ID
     */
    getPageById(orgId: bigint, id: bigint): Promise<ContentPage | null>;
    /**
     * Get page by slug
     */
    getPageBySlug(orgId: bigint, slug: string): Promise<ContentPage | null>;
    /**
     * Get pages with filtering
     */
    getPages(orgId: bigint, filters?: ContentPageFilters): Promise<{
        pages: ContentPage[];
        total: number;
    }>;
    /**
     * Delete a page
     */
    deletePage(orgId: bigint, id: bigint): Promise<boolean>;
    /**
     * Publish a page
     */
    publishPage(orgId: bigint, id: bigint): Promise<ContentPage>;
    /**
     * Get minimal published-page rows for sitemap generation.
     */
    getSitemapPages(orgId: string): Promise<{
        id: string;
        slug: string;
        updated_at: Date;
        published_at: Date | null;
    }[]>;
    /**
     * Get templates
     */
    getTemplates(orgId: bigint): Promise<ContentPage[]>;
    /**
     * Duplicate from template
     */
    duplicateFromTemplate(orgId: bigint, templateId: bigint, newTitle: string): Promise<ContentPage>;
}
//# sourceMappingURL=contentPages.d.ts.map