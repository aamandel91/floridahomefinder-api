import type { ContentPage, CreateContentPageInput, UpdateContentPageInput, ContentPageFilters } from '../types/contentPage.js';
export declare class ContentPagesRepository {
    createPage(orgId: bigint, input: CreateContentPageInput): Promise<ContentPage>;
    updatePage(orgId: bigint, id: bigint, input: UpdateContentPageInput): Promise<ContentPage>;
    getPageById(orgId: bigint, id: bigint): Promise<ContentPage | null>;
    getPageBySlug(orgId: bigint, slug: string): Promise<ContentPage | null>;
    getPages(orgId: bigint, filters?: ContentPageFilters): Promise<{
        pages: ContentPage[];
        total: number;
    }>;
    deletePage(orgId: bigint, id: bigint): Promise<boolean>;
    publishPage(orgId: bigint, id: bigint): Promise<ContentPage>;
    getSitemapPages(orgId: string): Promise<Array<{
        id: string;
        slug: string;
        updated_at: Date;
        published_at: Date | null;
    }>>;
    getTemplates(orgId: bigint): Promise<ContentPage[]>;
    duplicateFromTemplate(orgId: bigint, templateId: bigint, newTitle: string): Promise<ContentPage>;
    private formatPage;
    private generateSlug;
}
//# sourceMappingURL=contentPages.d.ts.map