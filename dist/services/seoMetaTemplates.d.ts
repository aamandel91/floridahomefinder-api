import RepliersService from './repliers.js';
import type { SeoMetaTemplate, SeoMetaTemplateUpsertInput, SeoPageType, TemplateContext, PreviewResult } from '../types/seoMetaTemplates.js';
export declare class SeoMetaTemplatesService {
    private repliers;
    constructor(repliers: RepliersService);
    getAll(): Promise<SeoMetaTemplate[]>;
    getByPageType(pageType: string): Promise<SeoMetaTemplate | null>;
    upsert(pageType: string, input: SeoMetaTemplateUpsertInput, userId?: number): Promise<SeoMetaTemplate>;
    resetToDefault(pageType: string): Promise<SeoMetaTemplate>;
    /**
     * Replace `{TOKEN}` substrings using the context values. Unknown placeholders
     * are intentionally left in place so admins can see they typed a bad token
     * rather than getting silent empty strings. Empty/undefined context values
     * become empty strings (with light surrounding-whitespace cleanup).
     */
    resolveTemplate(template: string, context: TemplateContext): string;
    /**
     * Build a TemplateContext suited to the page type, merging caller-supplied
     * scope (city, subType, etc.) with live stats from Repliers when required.
     * Live stats are looked up via the 60s in-memory cache.
     */
    buildContext(pageType: SeoPageType, scope: {
        city?: string;
        cityDisplay?: string;
        stateAbbr?: string;
        stateFull?: string;
        county?: string;
        neighborhood?: string;
        zip?: string;
        subTypeSlug?: string;
        school?: string;
        schoolDistrict?: string;
        popularSearch?: string;
        companyName?: string;
    }, template?: {
        title_template: string;
        description_template: string;
    }): Promise<TemplateContext>;
    private cacheKey;
    private getLiveStats;
    /**
     * Sample data used by the admin preview pane — gives admins a sense of what
     * the rendered title/description looks like without hitting Repliers.
     */
    getSampleContextForPageType(pageType: SeoPageType): Promise<TemplateContext>;
    preview(pageType: SeoPageType): Promise<PreviewResult>;
    /** Returns the seeded default (for the admin "reset" link or first render). */
    getDefault(pageType: SeoPageType): {
        title_template: string;
        description_template: string;
    } | null;
}
//# sourceMappingURL=seoMetaTemplates.d.ts.map