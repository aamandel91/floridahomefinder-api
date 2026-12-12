import type { AIBlogPostRequest, AIBlogPostResponse, AIKeywordSuggestion, AIPageContentRequest, AIPageContentResponse } from '../types/aiContent.js';
export declare class AIContentService {
    private anthropic;
    constructor();
    /**
     * Generate a complete blog post
     */
    generateBlogPost(request: AIBlogPostRequest): Promise<AIBlogPostResponse>;
    /**
     * Suggest keywords for a topic
     */
    suggestKeywords(topic: string, city?: string): Promise<AIKeywordSuggestion[]>;
    /**
     * Generate page content from a structured request.
     *
     * Inputs (all derived from AIPageContentRequest):
     *   - pageType:     'city' | 'subType' | 'neighborhood' | etc — picks the
     *                   structure / heading style of the generated copy.
     *   - keyword:      primary SEO keyword the page should target.
     *   - location:     optional locality (e.g. 'Boca Raton, FL').
     *   - propertyType: optional property type (e.g. 'condos').
     *   - tone:         optional voice instruction (default: professional and informative).
     */
    generatePageContent(request: AIPageContentRequest): Promise<AIPageContentResponse>;
    /**
     * Generate content for multiple page requests at once (batch generation).
     *
     * Each request is processed sequentially with a small delay between calls
     * to stay below Anthropic's rate limits. A failure on one request is
     * logged and the loop continues with the next — partial results are
     * still returned.
     */
    generateBatchContent(requests: AIPageContentRequest[]): Promise<AIPageContentResponse[]>;
    /**
     * Fetch LiveBy demographics for a neighborhood from the Repliers /locations
     * endpoint using the supplied locationId.  Returns null when:
     *   - No locationId is provided.
     *   - The request fails or returns no locations.
     *   - The location has no demographics section.
     */
    fetchNeighborhoodDemographics(locationId: string): Promise<Record<string, unknown> | null>;
    /**
     * Look up a neighborhood's LiveBy locationId via the Repliers
     * /locations/autocomplete endpoint.  Returns the first match, or null.
     */
    lookupNeighborhoodLocationId(name: string, city: string): Promise<string | null>;
    /**
     * Generate a factual, no-steering neighborhood narrative grounded strictly
     * in the LiveBy demographics data provided.
     *
     * The "no-steering rule":
     *   – Report only what the numbers say.
     *   – Never recommend, endorse, or use evaluative superlatives.
     *   – Every claim must be traceable to a value in the supplied data.
     *   – If a field is absent, omit the corresponding claim.
     *
     * Returns plain paragraphs separated by `\n\n` (valid Markdown for storage
     * in a ContentPage text module, rendered via ReactMarkdown on the site).
     */
    generateNeighborhoodNarrative(input: {
        name: string;
        city: string;
        demographics: Record<string, unknown> | null;
    }): Promise<{
        narrative: string;
    }>;
    /**
     * Generate SEO-optimized HTML guide content for a city or neighborhood page.
     * Used by the admin editor's "AI Generate" tab.
     */
    generateSeoGuide(input: {
        pageType: 'city' | 'neighborhood';
        name: string;
        description?: string;
        amenities?: string[];
        notes: string;
    }): Promise<{
        html: string;
    }>;
}
//# sourceMappingURL=aiContent.d.ts.map