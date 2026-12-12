import { Anthropic } from '@anthropic-ai/sdk';
import { getMarketContext } from '../utils/aiPromptContext.js';
import { tenant } from '../config/tenant.config.js';
export class AIContentService {
    anthropic;
    constructor() {
        this.anthropic = new Anthropic({
            apiKey: process.env['ANTHROPIC_API_KEY'] || ''
        });
    }
    /**
     * Generate a complete blog post
     */
    async generateBlogPost(request) {
        const cityContext = request.city ? ` in ${request.city}` : '';
        const toneInstruction = request.tone || 'professional and informative';
        const lengthTarget = request.length || 1500;
        const marketContext = getMarketContext(request.marketId ?? 'south-florida');
        const prompt = `Generate a comprehensive SEO-optimized blog post about "${request.keyword}"${cityContext}.

Requirements:
- Tone: ${toneInstruction}
- Target length: ${lengthTarget} words
- Format: Markdown
- Include: Title, excerpt, full article content
- SEO: Meta title, meta description, keywords, tags
- Minimum 1500 words
- Include H2 and H3 headings
- Include a meta description under 160 characters
- Include local South Florida market data where relevant
- End with a call to action to contact ${tenant.brand.teamName}

The blog post should:
1. Be engaging and valuable to readers
2. Include real estate expertise and insights
3. Use proper headings (H2, H3) for structure
4. Include actionable tips and advice
5. Be optimized for search engines

Respond with a JSON object containing:
{
  "title": "Engaging blog title (under 60 characters)",
  "excerpt": "Compelling excerpt (under 160 characters)",
  "content": "Full markdown article content",
  "meta_title": "SEO meta title (under 60 characters)",
  "meta_description": "SEO meta description (under 160 characters)",
  "meta_keywords": ["keyword1", "keyword2", "keyword3"],
  "tags": ["tag1", "tag2", "tag3"]
}`;
        const message = await this.anthropic.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 4000,
            system: marketContext,
            messages: [
                {
                    role: 'user',
                    content: prompt
                }
            ]
        });
        const block = message.content[0];
        const responseText = block && block.type === 'text' ? block.text : '';
        try {
            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('No JSON found in AI response');
            }
            const result = JSON.parse(jsonMatch[0]);
            return {
                title: result.title || `Guide to ${request.keyword}`,
                excerpt: result.excerpt || '',
                content: result.content || '',
                meta_title: result.meta_title || result.title,
                meta_description: result.meta_description || result.excerpt,
                meta_keywords: result.meta_keywords || [],
                tags: result.tags || []
            };
        }
        catch (error) {
            console.error('Error parsing AI blog response:', error);
            throw new Error('Failed to generate blog post');
        }
    }
    /**
     * Suggest keywords for a topic
     */
    async suggestKeywords(topic, city) {
        const cityContext = city ? ` in ${city}` : '';
        const prompt = `Suggest 10 high-value SEO keywords related to "${topic}"${cityContext}, specifically targeting South Florida buyer and seller intent (Broward County and Palm Beach County).

For each keyword, provide:
- keyword: the actual keyword phrase
- searchVolume: estimated monthly searches (1-10000)
- difficulty: SEO difficulty (1-100, where higher is more difficult)
- opportunityScore: opportunity rating (1-100, where higher is better opportunity)
- relatedKeywords: array of 3-5 related keywords

Focus on:
- South Florida buyer intent (relocation, luxury, waterfront, 55+, gated communities)
- South Florida seller intent (home valuation, listing prep, market timing)
- Specific city and neighborhood targeting (Boca Raton, Parkland, Delray Beach, Fort Lauderdale, Weston, etc.)
- Long-tail and question-based queries
- Where relevant, include Spanish-language search terms as secondary suggestions in the relatedKeywords array, reflecting the significant Latin American buyer demographic in South Florida. Only include Spanish terms when they meaningfully match the topic - skip them for hyper-local English-only terms.

Respond with a JSON array of keyword objects.`;
        const message = await this.anthropic.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 2000,
            system: getMarketContext('south-florida'),
            messages: [
                {
                    role: 'user',
                    content: prompt
                }
            ]
        });
        const block = message.content[0];
        const responseText = block && block.type === 'text' ? block.text : '';
        try {
            const jsonMatch = responseText.match(/\[[\s\S]*\]/);
            if (!jsonMatch) {
                throw new Error('No JSON array found in AI response');
            }
            const keywords = JSON.parse(jsonMatch[0]);
            return keywords;
        }
        catch (error) {
            console.error('Error parsing keyword suggestions:', error);
            return [];
        }
    }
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
    async generatePageContent(request) {
        const toneInstruction = request.tone || 'professional and informative';
        const marketContext = getMarketContext(request.marketId ?? 'south-florida');
        const locationLine = request.location ? `Location: ${request.location}` : '';
        const propertyTypeLine = request.propertyType
            ? `Property type: ${request.propertyType}`
            : '';
        const contextLines = [locationLine, propertyTypeLine]
            .filter(Boolean)
            .join('\n');
        const contextBlock = contextLines ? `\nContext:\n${contextLines}\n` : '';
        const prompt = `Generate structured page content for a "${request.pageType}" page that can be saved directly into a CMS.

Primary keyword: ${request.keyword}${contextBlock}
Tone: ${toneInstruction}

Return JSON in EXACTLY this shape — no markdown, no code fences, just JSON:

{
  "content": {
    "modules": [
      { "type": "hero", "data": { "heading": "", "subheading": "" } },
      { "type": "text", "data": { "content": "<Markdown body of ~500-800 words with ## and ### sections>" } },
      { "type": "faq", "data": { "items": [ { "question": "", "answer": "" }, { "question": "", "answer": "" }, { "question": "", "answer": "" } ] } },
      { "type": "cta", "data": { "heading": "", "buttonLabel": "", "buttonHref": "/contact" } }
    ],
    "sidebar": [
      { "type": "text", "data": { "heading": "At a Glance", "content": "<short Markdown summary, 2-3 sentences>" } }
    ]
  },
  "meta_title": "SEO meta title (under 60 characters, includes keyword)",
  "meta_description": "SEO meta description (under 160 characters, includes keyword)",
  "meta_keywords": ["5-8 related keywords"],
  "structured_data": {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": "<same as meta_title>",
    "description": "<same as meta_description>"
  }
}

Rules for the body 'text' module:
- Markdown (use ##, ###, paragraphs, -/* lists, **bold**) — NOT raw HTML
- ~500-800 words total
- Naturally include the primary keyword in the first paragraph
- Specific to the location and/or property type when provided
- Engaging, valuable, and SEO-optimized`;
        const message = await this.anthropic.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 3000,
            system: marketContext,
            messages: [
                {
                    role: 'user',
                    content: prompt
                }
            ]
        });
        const block = message.content[0];
        const responseText = block && block.type === 'text' ? block.text : '';
        try {
            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('No JSON found in AI response');
            }
            const result = JSON.parse(jsonMatch[0]);
            // Defensive defaults so we always return a valid AIPageContentResponse
            // even when Claude omits or mangles a field.
            const modules = Array.isArray(result.content?.modules)
                ? result.content.modules
                : [];
            const sidebar = Array.isArray(result.content?.sidebar)
                ? result.content.sidebar
                : [];
            const response = {
                content: { modules, sidebar },
                meta_title: result.meta_title || '',
                meta_description: result.meta_description || '',
                meta_keywords: Array.isArray(result.meta_keywords)
                    ? result.meta_keywords
                    : []
            };
            if (result.structured_data)
                response.structured_data = result.structured_data;
            return response;
        }
        catch (error) {
            console.error('Error parsing page content response:', error);
            throw new Error('Failed to generate page content');
        }
    }
    /**
     * Generate content for multiple page requests at once (batch generation).
     *
     * Each request is processed sequentially with a small delay between calls
     * to stay below Anthropic's rate limits. A failure on one request is
     * logged and the loop continues with the next — partial results are
     * still returned.
     */
    async generateBatchContent(requests) {
        const results = [];
        for (const request of requests) {
            try {
                const content = await this.generatePageContent(request);
                results.push(content);
                // Small delay to avoid rate limiting
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
            catch (error) {
                console.error('Error generating batch content:', error);
                // Continue with next item even if one fails
            }
        }
        return results;
    }
    // ── LiveBy / neighborhood narrative ────────────────────────────────────────
    /**
     * Fetch LiveBy demographics for a neighborhood from the Repliers /locations
     * endpoint using the supplied locationId.  Returns null when:
     *   - No locationId is provided.
     *   - The request fails or returns no locations.
     *   - The location has no demographics section.
     */
    async fetchNeighborhoodDemographics(locationId) {
        const apiKey = process.env['REPLIERS_API_KEY'] || '';
        if (!apiKey || !locationId)
            return null;
        try {
            const url = `https://api.repliers.io/locations?locationId=${encodeURIComponent(locationId)}`;
            const res = await fetch(url, { headers: { 'REPLIERS-API-KEY': apiKey } });
            if (!res.ok)
                return null;
            const json = await res.json();
            return json.locations?.[0]?.demographics ?? null;
        }
        catch {
            return null;
        }
    }
    /**
     * Look up a neighborhood's LiveBy locationId via the Repliers
     * /locations/autocomplete endpoint.  Returns the first match, or null.
     */
    async lookupNeighborhoodLocationId(name, city) {
        const apiKey = process.env['REPLIERS_API_KEY'] || '';
        if (!apiKey)
            return null;
        try {
            const params = new URLSearchParams({
                search: name,
                type: 'neighborhood',
                state: 'FL',
                resultsPerPage: '3',
            });
            if (city)
                params.set('city', city);
            const url = `https://csr-api.repliers.io/locations/autocomplete?${params}`;
            const res = await fetch(url, { headers: { 'REPLIERS-API-KEY': apiKey } });
            if (!res.ok)
                return null;
            const data = await res.json();
            const results = Array.isArray(data) ? data : [];
            // Prefer an exact match on name (case-insensitive); fall back to first result.
            const exact = results.find((r) => r.name?.toLowerCase() === name.toLowerCase());
            return (exact ?? results[0])?.locationId ?? null;
        }
        catch {
            return null;
        }
    }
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
    async generateNeighborhoodNarrative(input) {
        const { name, city, demographics } = input;
        // Build a compact, human-readable data block from whitelisted fields only.
        // Whitelist mirrors LIVEBY_PUBLIC_FIELDS[neighborhood] from the frontend.
        const lines = [];
        const housing = demographics?.housing;
        const transportation = demographics?.transportation;
        const household = demographics?.household;
        if (housing) {
            if (housing.medianHomeValue != null)
                lines.push(`Median home value: $${Number(housing.medianHomeValue).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
            if (housing.medianRent != null)
                lines.push(`Median rent: $${Number(housing.medianRent).toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo`);
            if (housing.ownerOccupiedRate != null) {
                const pct = Math.round(Number(housing.ownerOccupiedRate) * 100);
                lines.push(`Owner-occupied rate: ${pct}%`);
            }
            if (housing.medianYearBuilt != null)
                lines.push(`Median year built: ${housing.medianYearBuilt}`);
            if (housing.totalHouseholds != null)
                lines.push(`Total households: ${Number(housing.totalHouseholds).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
            if (housing.sqMiles != null)
                lines.push(`Area: ${Number(housing.sqMiles).toFixed(2)} sq miles`);
        }
        if (transportation) {
            if (transportation.medianCommuteMinutes != null)
                lines.push(`Median commute: ${Math.round(Number(transportation.medianCommuteMinutes))} minutes`);
            if (transportation.driveAlone != null)
                lines.push(`Drive alone to work: ${Math.round(Number(transportation.driveAlone) * 100)}%`);
            if (transportation.publicTransit != null)
                lines.push(`Public transit commuters: ${Math.round(Number(transportation.publicTransit) * 100)}%`);
            if (transportation.workFromHome != null)
                lines.push(`Work from home: ${Math.round(Number(transportation.workFromHome) * 100)}%`);
        }
        if (household) {
            if (household.avgSize != null)
                lines.push(`Average household size: ${Number(household.avgSize).toFixed(1)} people`);
        }
        const dataBlock = lines.length > 0
            ? lines.join('\n')
            : '(No LiveBy data available — write from general knowledge of Florida real estate only.)';
        const prompt = `You are a neutral neighborhood reporter writing for a Florida real estate website.

Your task: convert the data below into 2–3 readable paragraphs that describe ${name}, ${city}, FL.

NO-STEERING RULE (mandatory — violations will be rejected):
- Do NOT recommend this neighborhood to any group or type of buyer/renter.
- Do NOT use evaluative adjectives: "great", "ideal", "perfect", "beautiful", "vibrant", "thriving", "sought-after", "popular", "desirable", or any synonym.
- Do NOT make any claim beyond what the data supports.
- Every sentence must be traceable to a number in the data block below.
- If a field is absent, omit that claim entirely — do not infer or estimate.

DATA (LiveBy / U.S. Census estimates for ${name}, ${city}, FL):
${dataBlock}

FORMAT:
- Plain paragraphs only — no bullet points, no headings, no HTML tags.
- 2–3 paragraphs, each 2–4 sentences.
- Mention "${name}" naturally in the first sentence.
- Do not include a conclusion or call to action.

Output the paragraphs only. No preamble, no title, no commentary.`;
        const message = await this.anthropic.messages.create({
            model: 'claude-haiku-4-5',
            max_tokens: 600,
            messages: [{ role: 'user', content: prompt }],
        });
        const block = message.content[0];
        const raw = block && block.type === 'text' ? block.text.trim() : '';
        return { narrative: raw };
    }
    /**
     * Generate SEO-optimized HTML guide content for a city or neighborhood page.
     * Used by the admin editor's "AI Generate" tab.
     */
    async generateSeoGuide(input) {
        const { pageType, name, description, amenities, notes } = input;
        const typeLabel = pageType === 'city' ? 'city' : 'neighborhood';
        const amenitiesLine = amenities && amenities.length > 0
            ? `Key amenities/features: ${amenities.join(', ')}`
            : '';
        const prompt = `You are an expert real estate content writer specializing in South Florida luxury markets.

Generate SEO-optimized HTML guide content for the following ${typeLabel} page on a real estate website.

${typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1)} name: ${name}
${description ? `Short description: ${description}` : ''}
${amenitiesLine}

Information and notes provided by the editor:
${notes}

Requirements:
- Output ONLY valid HTML — no markdown, no code fences, no explanation outside the HTML
- Start with an <h2> tag (the page already has an <h1>)
- Use proper semantic HTML: <h2>, <h3>, <p>, <ul>, <li>, <strong>, <em>
- Structure: engaging intro paragraph, 2–4 themed sections with <h2> headings, bullet lists where appropriate, closing CTA paragraph
- SEO best practices: naturally weave in "${name} real estate", "${name} homes for sale", and related long-tail phrases
- Tone: professional, warm, and aspirational — targeting luxury home buyers and affluent relocators
- Length: 400–700 words of visible text
- Do NOT include <html>, <head>, <body>, or <style> tags — only the content fragment
- Do NOT include any call-to-action links or placeholder href values
- Do NOT repeat known-bad Sierra city claims even if they appear in the editor notes:
  Boca Raton "23 miles of coastline"; "nation's #1-ranked" club; inaccurate "PGA Tour" wording;
  Coral Springs Heron Bay "championship golf course"; Turtle Run "in eastern Coral Springs"
  (Turtle Run is western); conflicting Miami drive times (do not list Miami as both ~30 and ~45 minutes)

Output the HTML content fragment directly.`;
        const message = await this.anthropic.messages.create({
            model: 'claude-haiku-4-5',
            max_tokens: 2000,
            messages: [{ role: 'user', content: prompt }],
        });
        const block = message.content[0];
        const raw = block && block.type === 'text' ? block.text.trim() : '';
        // Strip any accidental code-fence wrapping
        const html = raw
            .replace(/^```html?\n?/i, '')
            .replace(/\n?```$/i, '')
            .trim();
        return { html };
    }
}
//# sourceMappingURL=aiContent.js.map