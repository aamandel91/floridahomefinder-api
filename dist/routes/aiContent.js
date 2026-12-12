import { Router } from 'express';
import { KeywordQueueService } from '../services/keywordQueue.js';
import { aiContentService, bulkPageGenerationService, repliersLocationsService } from '../services/instances.js';
import { ContentPagesRepository } from '../repository/contentPages.js';
const router = Router();
function getAiContentService() {
    return aiContentService;
}
function getBulkPageGenerationService() {
    return bulkPageGenerationService;
}
function getRepliersLocationsService() {
    return repliersLocationsService;
}
function getKeywordQueueService() {
    return new KeywordQueueService();
}
router.post('/blog', async (req, res, next) => {
    try {
        const service = getAiContentService();
        const request = req.body;
        if (!request.keyword) {
            return res.status(400).json({ error: 'Keyword is required' });
        }
        const result = await service.generateBlogPost(request);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.post('/keywords', async (req, res, next) => {
    try {
        const service = getAiContentService();
        const { topic, city } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Topic is required' });
        }
        const keywords = await service.suggestKeywords(topic, city);
        res.json({ keywords });
    }
    catch (err) {
        next(err);
    }
});
router.post('/page', async (req, res, next) => {
    try {
        const service = getAiContentService();
        const request = req.body;
        if (!request.pageType || !request.keyword) {
            return res.status(400).json({
                error: 'Page type and keyword are required',
            });
        }
        const result = await service.generatePageContent(request);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.post('/batch', async (req, res, next) => {
    try {
        const service = getAiContentService();
        const { requests } = req.body;
        if (!requests || !Array.isArray(requests) || requests.length === 0) {
            return res.status(400).json({ error: 'Requests array is required' });
        }
        if (requests.length > 50) {
            return res.status(400).json({ error: 'Maximum 50 pages per batch' });
        }
        const results = await service.generateBatchContent(requests);
        res.json({ results });
    }
    catch (err) {
        next(err);
    }
});
router.post('/bulk-pages/preview', async (req, res, next) => {
    try {
        const service = getBulkPageGenerationService();
        const request = req.body;
        if (!request.pageType ||
            !request.selectedIds ||
            request.selectedIds.length === 0) {
            return res.status(400).json({
                error: 'Page type and selected IDs are required',
            });
        }
        const preview = await service.previewPages(request);
        res.json({ preview });
    }
    catch (err) {
        next(err);
    }
});
router.post('/bulk-pages/generate', async (req, res, next) => {
    try {
        const service = getBulkPageGenerationService();
        const orgId = req.orgId;
        const body = req.body;
        if (body && body.mode === 'crossProduct') {
            const cpReq = body;
            if (!Array.isArray(cpReq.combinations) ||
                cpReq.combinations.length === 0) {
                return res.status(400).json({
                    error: 'combinations array is required for crossProduct mode',
                });
            }
            if (cpReq.combinations.length > 200) {
                return res.status(400).json({
                    error: 'Maximum 200 combinations per cross-product generation',
                });
            }
            const invalid = cpReq.combinations.find((c) => !c ||
                typeof c.city !== 'string' ||
                typeof c.subtype !== 'string' ||
                c.city.trim() === '' ||
                c.subtype.trim() === '');
            if (invalid) {
                return res.status(400).json({
                    error: 'Each combination must have non-empty city and subtype strings',
                });
            }
            const result = await service.generateCrossProductPages(BigInt(orgId), cpReq);
            res.json(result);
            return;
        }
        const request = body;
        if (!request.pageType ||
            !request.selectedIds ||
            request.selectedIds.length === 0) {
            return res.status(400).json({
                error: 'Page type and selected IDs are required',
            });
        }
        if (request.selectedIds.length > 100) {
            return res.status(400).json({
                error: 'Maximum 100 pages per bulk generation',
            });
        }
        const result = await service.generatePages(BigInt(orgId), request);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.get('/locations/cities', async (req, res, next) => {
    try {
        const service = getRepliersLocationsService();
        const cities = await service.getCities();
        res.json({ cities });
    }
    catch (err) {
        next(err);
    }
});
router.get('/locations/zipcodes', async (req, res, next) => {
    try {
        const service = getRepliersLocationsService();
        const zipcodes = await service.getZipCodes();
        res.json({ zipcodes });
    }
    catch (err) {
        next(err);
    }
});
router.get('/locations/neighborhoods', async (req, res, next) => {
    try {
        const service = getRepliersLocationsService();
        const cityFilter = req.query.city || undefined;
        const neighborhoods = await service.getNeighborhoods(cityFilter);
        res.json({ neighborhoods });
    }
    catch (err) {
        next(err);
    }
});
// ── Neighborhood narrative generation ─────────────────────────────────────────
/**
 * POST /ai-content/locations/neighborhoods/generate
 *
 * Generate (or regenerate) a no-steering, LiveBy-grounded narrative for a
 * single neighborhood and save it as a draft ContentPage.
 *
 * Body: { name: string; city: string; locationId?: string }
 *
 * The slug used for the ContentPage is `{city-slug}/{neighborhood-slug}`,
 * which matches how catchallRender.tsx looks up CMS content for
 * /{city}/{neighborhood} page routes.
 */
router.post('/locations/neighborhoods/generate', async (req, res, next) => {
    try {
        const aiService = getAiContentService();
        const locService = getRepliersLocationsService();
        const orgId = req.orgId;
        if (!orgId)
            return res.status(401).json({ error: 'Org context required' });
        const { name, city, locationId: suppliedLocationId } = req.body;
        if (!name?.trim() || !city?.trim()) {
            return res.status(400).json({ error: 'name and city are required' });
        }
        // Build ContentPage slug to match catchallRender's lookup.
        const toSlug = (s) => s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        const pageSlug = `${toSlug(city)}/${toSlug(name)}`;
        // 1. Resolve locationId (supplied → lookup by name+city).
        let locationId = suppliedLocationId ?? null;
        if (!locationId) {
            locationId = await aiService.lookupNeighborhoodLocationId(name, city);
        }
        // 2. Fetch LiveBy demographics (best-effort — null is fine).
        const demographics = locationId
            ? await aiService.fetchNeighborhoodDemographics(locationId)
            : null;
        // 3. Generate narrative.
        const { narrative } = await aiService.generateNeighborhoodNarrative({
            name: name.trim(),
            city: city.trim(),
            demographics,
        });
        // 4. Upsert ContentPage (create if absent, overwrite content if exists).
        const pagesRepo = new ContentPagesRepository();
        const existing = await pagesRepo.getPageBySlug(BigInt(orgId), pageSlug);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const narrativeContent = {
            modules: [{ id: 'narrative', type: 'text', data: { content: narrative } }],
            sidebar: [],
        };
        let page;
        if (existing) {
            page = await pagesRepo.updatePage(BigInt(orgId), BigInt(existing.id), {
                content: narrativeContent,
                status: 'draft',
            });
        }
        else {
            page = await pagesRepo.createPage(BigInt(orgId), {
                title: `${name}, ${city} — Neighborhood Narrative`,
                slug: pageSlug,
                category: 'neighborhood',
                status: 'draft',
                content: narrativeContent,
            });
        }
        res.json({
            pageId: String(page.id),
            slug: pageSlug,
            narrative,
            status: page.status,
            hasLiveByData: demographics !== null,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /ai-content/locations/neighborhoods/generate-top100
 *
 * Queue narrative generation for the top 100 neighborhoods by active inventory.
 * Processes sequentially with a short inter-call delay.
 * Already-published pages are skipped; draft pages are regenerated.
 *
 * Body: { city?: string }  — optional city filter
 */
router.post('/locations/neighborhoods/generate-top100', async (req, res, next) => {
    try {
        const aiService = getAiContentService();
        const locService = getRepliersLocationsService();
        const pagesRepo = new ContentPagesRepository();
        const orgId = req.orgId;
        if (!orgId)
            return res.status(401).json({ error: 'Org context required' });
        const { city: cityFilter } = req.body;
        // Fetch all neighborhoods sorted by active inventory, cap at 100.
        const all = await locService.getNeighborhoods(cityFilter);
        const top100 = [...all]
            .sort((a, b) => b.activeCount - a.activeCount)
            .slice(0, 100);
        const toSlug = (s) => s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        let generated = 0;
        let skipped = 0;
        const failed = [];
        for (const nbh of top100) {
            const nbhCity = nbh.city || cityFilter || '';
            const pageSlug = `${toSlug(nbhCity)}/${toSlug(nbh.name)}`;
            // Skip already-published pages.
            const existing = await pagesRepo.getPageBySlug(BigInt(orgId), pageSlug);
            if (existing?.status === 'published') {
                skipped++;
                continue;
            }
            try {
                const locationId = await aiService.lookupNeighborhoodLocationId(nbh.name, nbhCity);
                const demographics = locationId
                    ? await aiService.fetchNeighborhoodDemographics(locationId)
                    : null;
                const { narrative } = await aiService.generateNeighborhoodNarrative({
                    name: nbh.name,
                    city: nbhCity,
                    demographics,
                });
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const narrativeContent = {
                    modules: [{ id: 'narrative', type: 'text', data: { content: narrative } }],
                    sidebar: [],
                };
                if (existing) {
                    await pagesRepo.updatePage(BigInt(orgId), BigInt(existing.id), {
                        content: narrativeContent,
                        status: 'draft',
                    });
                }
                else {
                    await pagesRepo.createPage(BigInt(orgId), {
                        title: `${nbh.name}, ${nbhCity} — Neighborhood Narrative`,
                        slug: pageSlug,
                        category: 'neighborhood',
                        status: 'draft',
                        content: narrativeContent,
                    });
                }
                generated++;
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : 'Unknown error';
                failed.push({ name: nbh.name, city: nbhCity, error: msg });
            }
            // Rate-limit: ~1 req/s to Anthropic.
            await new Promise((r) => setTimeout(r, 1000));
        }
        res.json({ generated, skipped, failed: failed.length, errors: failed });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /ai-content/locations/neighborhoods/cms-status
 *
 * Return the ContentPage status for every neighborhood in the configured
 * search area.  The response is a map: `{ [slug]: 'draft' | 'published' }`.
 * Slugs absent from the map have no ContentPage yet.
 */
router.get('/locations/neighborhoods/cms-status', async (req, res, next) => {
    try {
        const pagesRepo = new ContentPagesRepository();
        const orgId = req.orgId;
        if (!orgId)
            return res.status(401).json({ error: 'Org context required' });
        // Fetch all neighborhood-category pages (draft + published).
        const { pages } = await pagesRepo.getPages(BigInt(orgId), {
            category: 'neighborhood',
            limit: 5000,
        });
        const statusMap = {};
        for (const p of pages) {
            statusMap[p.slug] = p.status;
        }
        res.json({ status: statusMap });
    }
    catch (err) {
        next(err);
    }
});
router.get('/keyword-queue', async (req, res, next) => {
    try {
        const service = getKeywordQueueService();
        const status = req.query.status;
        const city = req.query.city;
        const priorityMinRaw = req.query.priority_min;
        const allowedStatuses = [
            'pending',
            'generating',
            'done',
            'failed',
        ];
        if (status && !allowedStatuses.includes(status)) {
            return res.status(400).json({ error: 'Invalid status filter' });
        }
        const priorityMin = priorityMinRaw !== undefined ? Number(priorityMinRaw) : undefined;
        if (priorityMinRaw !== undefined && Number.isNaN(priorityMin)) {
            return res.status(400).json({ error: 'priority_min must be a number' });
        }
        const filters = {};
        if (status)
            filters.status = status;
        if (city)
            filters.city = city;
        if (priorityMin !== undefined)
            filters.priority_min = priorityMin;
        const items = await service.list(filters);
        res.json({ items });
    }
    catch (err) {
        next(err);
    }
});
router.post('/keyword-queue', async (req, res, next) => {
    try {
        const service = getKeywordQueueService();
        const body = req.body;
        if (!body || !Array.isArray(body.items) || body.items.length === 0) {
            return res.status(400).json({ error: 'items array is required' });
        }
        if (body.items.length > 500) {
            return res.status(400).json({
                error: 'Maximum 500 keywords per request',
            });
        }
        const invalid = body.items.find((it) => !it || typeof it.keyword !== 'string' || it.keyword.trim() === '');
        if (invalid) {
            return res.status(400).json({
                error: 'Each item must have a non-empty keyword string',
            });
        }
        const inserted = await service.addMany(body.items);
        res.json({ items: inserted });
    }
    catch (err) {
        next(err);
    }
});
router.delete('/keyword-queue/:id', async (req, res, next) => {
    try {
        const service = getKeywordQueueService();
        const id = req.params.id;
        if (!id) {
            return res.status(400).json({ error: 'id is required' });
        }
        const ok = await service.deleteById(id);
        if (!ok) {
            return res.status(404).json({ error: 'Queue entry not found' });
        }
        res.json({ ok: true });
    }
    catch (err) {
        next(err);
    }
});
router.post('/seo-guide', async (req, res, next) => {
    try {
        const service = getAiContentService();
        const { pageType, name, description, amenities, notes } = req.body;
        if (!name?.trim()) {
            return res.status(400).json({ error: 'name is required' });
        }
        if (!notes?.trim()) {
            return res.status(400).json({ error: 'notes is required' });
        }
        if (pageType && pageType !== 'city' && pageType !== 'neighborhood') {
            return res.status(400).json({ error: 'pageType must be city or neighborhood' });
        }
        const result = await service.generateSeoGuide({
            pageType: pageType ?? 'neighborhood',
            name: name.trim(),
            description: description?.trim(),
            amenities,
            notes: notes.trim(),
        });
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.post('/keyword-queue/process', async (req, res, next) => {
    try {
        const service = getKeywordQueueService();
        const body = (req.body || {});
        const requested = typeof body.count === 'number' ? body.count : 5;
        if (!Number.isInteger(requested) || requested < 1) {
            return res.status(400).json({
                error: 'count must be a positive integer',
            });
        }
        const count = Math.min(requested, 20);
        const authorEmail = req.user?.email;
        if (!authorEmail) {
            return res.status(401).json({
                error: 'Authenticated user email required',
            });
        }
        const result = await service.processNext(count, authorEmail);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=aiContent.js.map