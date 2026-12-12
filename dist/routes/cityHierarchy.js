import { Router } from 'express';
import { ClubsRepository } from '../repository/clubs.js';
import { CitiesRepository } from '../repository/areas.js';
import { CitiesService } from '../services/areas.js';
import { MlsCityModel } from '../models/City.js';
/**
 * City → Club → Subdivision hierarchy endpoints that live under `/cities`
 * without colliding with the existing MLS page-data router (`cities.ts`,
 * which owns `GET /`, `/by-county`, `/sitemap`, `/page-data/:slug`).
 *
 * Mounted AFTER `cities.ts` so Express falls through to these only when the
 * MLS router has no match.
 */
const router = Router();
function getService() {
    return new CitiesService(new CitiesRepository(), new ClubsRepository());
}
function parseContentOnly(value) {
    return value === 'true' || value === '1';
}
/**
 * GET /cities/by-slug/:slug
 *
 * The admin-managed city (hero, guide, boundary, features) merged with the
 * cron-synced MLS page data (listing counts, zips, neighborhoods, subtypes).
 * The public `/{city}` page reads both from here so it renders one document.
 */
router.get('/by-slug/:slug', async (req, res, next) => {
    try {
        const svc = getService();
        const city = await svc.getCityBySlug(req.params.slug);
        const pageData = await MlsCityModel.findOne({
            slug: city.slug,
            status: 'published',
        }).lean();
        res.json({ city, pageData: pageData ?? null });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /cities/:id/clubs
 *
 * Published clubs for a city. `withContent=true` applies the parent-page
 * gate (published AND authored content), falling back to the plain published
 * list so a city page never renders an empty club section.
 */
router.get('/:id/clubs', async (req, res, next) => {
    try {
        const svc = getService();
        const city = await svc.getCityById(req.params.id);
        const repo = new ClubsRepository();
        const result = await repo.getClubs({
            areaId: city.id,
            status: 'published',
            withContentOnly: parseContentOnly(req.query.withContent),
        });
        res.json({
            ...result,
            clubs: result.clubs.map((club) => ({ ...club, citySlug: city.slug })),
        });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=cityHierarchy.js.map