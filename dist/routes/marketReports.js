import { Router } from 'express';
import { runMarketReport, runMarketComparison, } from '../services/marketReport.js';
import { createMarketReport, getMarketReportByToken, createMarketComparison, getMarketComparisonByToken, } from '../services/marketReportPersistence.js';
// ─── Helpers ──────────────────────────────────────────────────────────────────
function parseFilters(raw) {
    function strArr(v) {
        if (!v)
            return undefined;
        if (Array.isArray(v))
            return v.map(String).filter(Boolean);
        if (typeof v === 'string')
            return v.split(',').map((s) => s.trim()).filter(Boolean);
        return undefined;
    }
    function num(v) {
        const n = Number(v);
        return Number.isFinite(n) && v !== '' && v != null ? n : undefined;
    }
    const label = typeof raw['label'] === 'string' && raw['label'].trim()
        ? raw['label'].trim()
        : 'Market Report';
    return {
        label,
        slug: typeof raw['slug'] === 'string' ? raw['slug'].trim() || undefined : undefined,
        city: strArr(raw['city']),
        zip: strArr(raw['zip']),
        area: strArr(raw['area']),
        neighborhood: strArr(raw['neighborhood']),
        locationId: strArr(raw['locationId']),
        style: strArr(raw['style']),
        propertyClass: strArr(raw['propertyClass']),
        minPrice: num(raw['minPrice']),
        maxPrice: num(raw['maxPrice']),
        minBeds: num(raw['minBeds']),
        maxBeds: num(raw['maxBeds']),
        minBaths: num(raw['minBaths']),
        maxBaths: num(raw['maxBaths']),
        minSqft: num(raw['minSqft']),
        maxSqft: num(raw['maxSqft']),
        minYearBuilt: num(raw['minYearBuilt']),
        maxYearBuilt: num(raw['maxYearBuilt']),
    };
}
function mapError(err, res, next) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('NO_GEOGRAPHY')) {
        return res.status(422).json({ message: msg.replace('NO_GEOGRAPHY: ', '') });
    }
    return next(err);
}
// ─── Public routes ────────────────────────────────────────────────────────────
const publicRouter = Router();
/** GET /api/market-reports/:token */
publicRouter.get('/:token', async (req, res, next) => {
    try {
        const report = await getMarketReportByToken(String(req.params['token'] ?? ''));
        if (!report)
            return res.status(404).json({ message: 'Market report not found or expired' });
        res.json(report);
    }
    catch (err) {
        next(err);
    }
});
/** GET /api/market-comparisons/:token */
export const comparisonPublicRouter = Router();
comparisonPublicRouter.get('/:token', async (req, res, next) => {
    try {
        const report = await getMarketComparisonByToken(String(req.params['token'] ?? ''));
        if (!report)
            return res.status(404).json({ message: 'Market comparison not found or expired' });
        res.json(report);
    }
    catch (err) {
        next(err);
    }
});
export default publicRouter;
// ─── Admin routes ─────────────────────────────────────────────────────────────
export const marketReportsAdminRouter = Router();
/**
 * POST /api/admin/market-reports/run
 * Run a market report without persisting (preview).
 */
marketReportsAdminRouter.post('/run', async (req, res, next) => {
    try {
        const body = (req.body ?? {});
        const filters = parseFilters(body);
        const result = await runMarketReport(filters);
        res.json(result);
    }
    catch (err) {
        mapError(err, res, next);
    }
});
/**
 * POST /api/admin/market-reports
 * Run a market report and persist it, returning a shareable URL.
 */
marketReportsAdminRouter.post('/', async (req, res, next) => {
    try {
        const body = (req.body ?? {});
        const filters = parseFilters(body);
        const createdBy = typeof req.user?.email === 'string' ? req.user.email : undefined;
        const report = await createMarketReport({ filters, createdBy });
        res.status(201).json(report);
    }
    catch (err) {
        mapError(err, res, next);
    }
});
/**
 * POST /api/admin/market-comparisons/run
 * Run a market comparison without persisting (preview).
 */
export const marketComparisonsAdminRouter = Router();
marketComparisonsAdminRouter.post('/run', async (req, res, next) => {
    try {
        const body = (req.body ?? {});
        const rawA = (body['marketA'] ?? {});
        const rawB = (body['marketB'] ?? {});
        const filtersA = parseFilters(rawA);
        const filtersB = parseFilters(rawB);
        const result = await runMarketComparison(filtersA, filtersB);
        res.json(result);
    }
    catch (err) {
        mapError(err, res, next);
    }
});
/**
 * POST /api/admin/market-comparisons
 * Run a market comparison and persist it, returning a shareable URL.
 */
marketComparisonsAdminRouter.post('/', async (req, res, next) => {
    try {
        const body = (req.body ?? {});
        const rawA = (body['marketA'] ?? {});
        const rawB = (body['marketB'] ?? {});
        const filtersA = parseFilters(rawA);
        const filtersB = parseFilters(rawB);
        const createdBy = typeof req.user?.email === 'string' ? req.user.email : undefined;
        const report = await createMarketComparison({ filtersA, filtersB, createdBy });
        res.status(201).json(report);
    }
    catch (err) {
        mapError(err, res, next);
    }
});
//# sourceMappingURL=marketReports.js.map