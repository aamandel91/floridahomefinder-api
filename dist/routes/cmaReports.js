import { Router } from 'express';
import { createCmaReport, getCmaReportByToken, } from '../services/cmaReport.js';
const router = Router();
function parseBody(body) {
    const addressRaw = (body['address'] || {});
    const detailsRaw = (body['details'] || {});
    const optionsRaw = (body['options'] || {});
    const fullAddress = typeof body['fullAddress'] === 'string' ? body['fullAddress'] : undefined;
    const address = {
        fullText: fullAddress ||
            (typeof addressRaw['fullText'] === 'string' ? addressRaw['fullText'] : undefined),
        streetNumber: addressRaw['streetNumber'] != null ? String(addressRaw['streetNumber']) : undefined,
        streetName: addressRaw['streetName'] != null ? String(addressRaw['streetName']) : undefined,
        streetSuffix: addressRaw['streetSuffix'] != null ? String(addressRaw['streetSuffix']) : undefined,
        unitNumber: addressRaw['unitNumber'] != null ? String(addressRaw['unitNumber']) : undefined,
        city: addressRaw['city'] != null ? String(addressRaw['city']) : undefined,
        zip: addressRaw['zip'] != null ? String(addressRaw['zip']) : undefined,
        state: addressRaw['state'] != null ? String(addressRaw['state']) : 'FL',
    };
    const details = {
        propertyType: detailsRaw['propertyType'] != null ? String(detailsRaw['propertyType']) : undefined,
        numBedrooms: detailsRaw['numBedrooms'] != null ? Number(detailsRaw['numBedrooms']) : undefined,
        numBathrooms: detailsRaw['numBathrooms'] != null ? Number(detailsRaw['numBathrooms']) : undefined,
        sqft: detailsRaw['sqft'] != null ? Number(detailsRaw['sqft']) : undefined,
        yearBuilt: detailsRaw['yearBuilt'] != null ? Number(detailsRaw['yearBuilt']) : undefined,
        swimmingPool: detailsRaw['swimmingPool'] != null ? String(detailsRaw['swimmingPool']) : undefined,
    };
    const lat = body['lat'] != null ? Number(body['lat']) : undefined;
    const long = body['long'] != null ? Number(body['long']) : undefined;
    const options = {};
    if (optionsRaw['radiusMiles'] != null)
        options.radiusMiles = Number(optionsRaw['radiusMiles']);
    if (optionsRaw['soldMonths'] != null)
        options.soldMonths = Number(optionsRaw['soldMonths']);
    if (optionsRaw['livingAreaPct'] != null) {
        options.livingAreaPct = Number(optionsRaw['livingAreaPct']);
    }
    if (optionsRaw['minComps'] != null)
        options.minComps = Number(optionsRaw['minComps']);
    if (optionsRaw['maxComps'] != null)
        options.maxComps = Number(optionsRaw['maxComps']);
    if (optionsRaw['autoWiden'] != null)
        options.autoWiden = Boolean(optionsRaw['autoWiden']);
    // Also accept top-level filter overrides (handy for MCP / admin forms)
    if (body['radiusMiles'] != null)
        options.radiusMiles = Number(body['radiusMiles']);
    if (body['soldMonths'] != null)
        options.soldMonths = Number(body['soldMonths']);
    if (body['livingAreaPct'] != null)
        options.livingAreaPct = Number(body['livingAreaPct']);
    return {
        address,
        details,
        lat: Number.isFinite(lat) ? lat : undefined,
        long: Number.isFinite(long) ? long : undefined,
        options: Object.keys(options).length ? options : undefined,
    };
}
function mapCmaError(err, res, next) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NO_COMPS') {
        return res.status(422).json({ message: 'Not enough comparable sales found for this address.' });
    }
    if (msg === 'GEOCODE_FAILED') {
        return res
            .status(422)
            .json({ message: 'Unable to locate this address. Please verify and try again.' });
    }
    return next(err);
}
/**
 * GET /api/cma/reports/:token — public read-only snapshot.
 */
router.get('/:token', async (req, res, next) => {
    try {
        const token = String(req.params['token'] || '');
        const report = await getCmaReportByToken(token);
        if (!report) {
            return res.status(404).json({ message: 'CMA report not found or expired' });
        }
        res.json(report);
    }
    catch (err) {
        next(err);
    }
});
export default router;
/** Admin handlers mounted under /api/admin/cma */
export const cmaAdminRouter = Router();
/**
 * POST /api/admin/cma/reports — run CMA, persist snapshot, return share URL.
 */
cmaAdminRouter.post('/reports', async (req, res, next) => {
    try {
        const body = (req.body || {});
        const { address, details, lat, long, options } = parseBody(body);
        if (!address.fullText && !address.city && !address.streetName) {
            return res.status(400).json({ message: 'address is required' });
        }
        const createdBy = (typeof body['createdBy'] === 'string' && body['createdBy']) ||
            (typeof req.user?.email === 'string' ? req.user.email : undefined);
        const report = await createCmaReport({
            address,
            details,
            lat,
            long,
            options,
            createdBy,
        });
        res.status(201).json(report);
    }
    catch (err) {
        mapCmaError(err, res, next);
    }
});
//# sourceMappingURL=cmaReports.js.map