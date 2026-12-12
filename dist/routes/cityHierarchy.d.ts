/**
 * City → Club → Subdivision hierarchy endpoints that live under `/cities`
 * without colliding with the existing MLS page-data router (`cities.ts`,
 * which owns `GET /`, `/by-county`, `/sitemap`, `/page-data/:slug`).
 *
 * Mounted AFTER `cities.ts` so Express falls through to these only when the
 * MLS router has no match.
 */
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=cityHierarchy.d.ts.map