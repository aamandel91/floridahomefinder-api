import { Router } from 'express';
import { elasticsearchSeoPagesService } from '../services/instances.js';
const router = Router();
/** Single path lookup — powers robots meta on club / subdivision pages. */
router.get('/lookup', async (req, res, next) => {
    try {
        const path = String(req.query.path ?? '').trim();
        if (!path) {
            return res.status(400).json({ error: 'path required' });
        }
        const doc = await elasticsearchSeoPagesService.getByPath(path);
        res
            .setHeader('Cache-Control', 'public, max-age=300, s-maxage=900')
            .json({ page: doc });
    }
    catch (err) {
        next(err);
    }
});
/** Bulk lookup for sitemap / link modules. */
router.get('/bulk', async (req, res, next) => {
    try {
        const raw = String(req.query.paths ?? '');
        const paths = raw
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean)
            .slice(0, 200);
        if (!paths.length) {
            return res.json({ pages: [] });
        }
        const pages = await elasticsearchSeoPagesService.getByPaths(paths);
        res
            .setHeader('Cache-Control', 'public, max-age=300, s-maxage=900')
            .json({ pages });
    }
    catch (err) {
        next(err);
    }
});
/** Indexable rows for sitemap generation (§4.2). */
router.get('/sitemap', async (_req, res, next) => {
    try {
        const pages = await elasticsearchSeoPagesService.listIndexable();
        res
            .setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600')
            .json({
            pages: pages.map((p) => ({ path: p.path, lastmod: p.lastmod })),
        });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=seoPages.js.map