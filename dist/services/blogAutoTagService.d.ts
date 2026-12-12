/**
 * AI auto-tagging (Track 3 of the SEO internal-linking initiative).
 *
 * Tag flattening strategy
 * -----------------------
 * Track 2's RelatedBlogPostsService scores blogs by checking whether a tag
 * preference (e.g. "fort-lauderdale", "boca-raton-condos") appears in the
 * blog's `tags[]` array as an un-prefixed slug. To keep Track 2 working
 * without changes, we flatten the structured AI output into `tags[]` as
 * follows:
 *
 *   - cities, counties, neighborhoods, topics  -> un-prefixed slug
 *     (e.g. "fort-lauderdale", "miami-dade", "waterfront", "luxury")
 *   - audience, seasonality                    -> prefixed slug
 *     (e.g. "audience:luxury-buyer", "season:winter")
 *
 * Audience/seasonality are prefixed because their values ("luxury-buyer",
 * "winter") could collide with topic-like words and they aren't useful to
 * the listings related-reading matcher anyway. RelatedBlogPostsService
 * harmlessly ignores any tag that doesn't match a preference, so prefixed
 * tags coexist cleanly with bare geo/topic slugs.
 *
 * The full structured output is also persisted to `blogs.suggested_tags`
 * (jsonb) for the admin UI and for re-runs that need to know what the AI
 * proposed before any admin pruning.
 */
export declare const TOPIC_ENUM: readonly ["buying", "selling", "investing", "luxury", "waterfront", "condos", "single-family", "new-construction", "schools", "market-update", "first-time-buyer", "relocation", "taxes", "insurance", "hoa", "mortgage", "design", "lifestyle"];
export declare const AUDIENCE_ENUM: readonly ["first-time-buyer", "investor", "luxury-buyer", "seller", "relocator", "snowbird", "downsizer"];
export declare const SEASONALITY_ENUM: readonly ["year-round", "winter", "spring", "summer", "fall", "hurricane-season", "season-2026"];
export type Topic = (typeof TOPIC_ENUM)[number];
export type Audience = (typeof AUDIENCE_ENUM)[number];
export type Seasonality = (typeof SEASONALITY_ENUM)[number];
export interface StructuredSuggestion {
    cities: string[];
    neighborhoods: string[];
    counties: string[];
    topics: Topic[];
    audience: Audience[];
    seasonality: Seasonality[];
    reasoning?: string;
}
export interface AutoTagResult {
    /** Structured suggestion grouped by dimension (slugs). */
    structured: StructuredSuggestion;
    /** Flat tags[] ready to write to `blogs.tags` (mix of bare + prefixed). */
    flatTags: string[];
    /** Metadata about this run. */
    meta: {
        model: string;
        ran_at: string;
        input_tokens: number;
        output_tokens: number;
        truncated: boolean;
        input_size_bytes: number;
        /** True if the call hit the API and returned a valid structured payload. */
        ok: boolean;
        /** Error string if !ok. Never throws. */
        error?: string;
    };
}
export interface AutoTagInput {
    title: string;
    content: string;
    excerpt?: string;
    /** Tags the admin has explicitly rejected on prior runs; passed to the model
     *  as a "never suggest these" constraint so reruns don't re-propose them. */
    rejected?: string[];
}
export declare class BlogAutoTagService {
    private anthropic;
    private cityBySlug;
    private countyBySlug;
    private neighborhoodBySlug;
    constructor();
    /** Returns true if the global kill switch is OFF. */
    isEnabled(): boolean;
    getModel(): string;
    /**
     * Generate AI-suggested tags for a blog post. Never throws.
     * Returns an empty structured result on any failure (API error, invalid
     * output, kill switch, missing API key).
     */
    suggest(input: AutoTagInput): Promise<AutoTagResult>;
    /**
     * Validate and normalize raw model output against the allow-lists.
     * Pure function: no I/O, easy to unit test. Exposed for tests.
     */
    validate(raw: unknown): StructuredSuggestion;
    /**
     * Flatten structured output into the existing tags[] convention. Geographic
     * + topic tags are bare slugs so RelatedBlogPostsService's matcher works
     * unchanged; audience and seasonality are namespaced. See top-of-file docs.
     * Exposed for tests.
     */
    flatten(s: StructuredSuggestion): string[];
    private filterCities;
    private filterNeighborhoods;
    private filterCounties;
    private asStringArray;
    private buildPrompt;
    private tagTool;
}
//# sourceMappingURL=blogAutoTagService.d.ts.map