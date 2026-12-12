import { Router } from 'express';
import joi from 'joi';
import { schoolsLookupService, repliersService, logger, } from '../services/instances.js';
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js';
import { listingSearchSchema } from '../validate/listings.js';
import { optionalAuth } from '../middleware/auth.js';
import { capInquiryResponse, clampInquiryPagination, getInquiryMaxResults, } from '../services/scrubber/soldGate.js';
const router = Router();
const LEVELS = ['elementary', 'middle', 'high', 'any'];
const schoolSearchSchema = joi.object({
    schoolRating: joi.number().min(0).max(10).default(0),
    schoolRatingMax: joi.number().min(0).max(10).default(0),
    schoolLevel: joi
        .string()
        .valid(...LEVELS)
        .default('any'),
    sortBy: joi.string().optional(),
    pageSize: joi.number().integer().min(1).max(200).default(24),
    page: joi.number().integer().min(1).default(1),
    filters: joi.object().unknown(true).default({}),
});
const REPLIERS_INFLATED_PAGE_SIZE = 200;
const toNum = (v) => {
    if (typeof v === 'number' && !Number.isNaN(v))
        return v;
    if (typeof v === 'string') {
        const n = Number(v);
        if (!Number.isNaN(n))
            return n;
    }
    return undefined;
};
const getListingCoords = (listing) => {
    const map = listing['map'];
    if (!map)
        return null;
    const lat = toNum(map['latitude']);
    const lng = toNum(map['longitude']);
    if (typeof lat !== 'number' || typeof lng !== 'number')
        return null;
    return { lat, lng };
};
const summarizeSchools = (best) => {
    const summary = {};
    for (const lvl of ['elementary', 'middle', 'high']) {
        const s = best[lvl];
        if (!s)
            continue;
        const entry = { name: s.name };
        if (typeof s.rating === 'number')
            entry.rating = s.rating;
        summary[lvl] = entry;
    }
    return summary;
};
const ratingFor = (best, level) => {
    if (level === 'any') {
        let max = -Infinity;
        for (const lvl of ['elementary', 'middle', 'high']) {
            const r = best[lvl]?.rating;
            if (typeof r === 'number' && r > max)
                max = r;
        }
        return max === -Infinity ? -Infinity : max;
    }
    const r = best[level]?.rating;
    return typeof r === 'number' ? r : -Infinity;
};
router.post('/with-schools', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = schoolSearchSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const { schoolRating, schoolRatingMax, schoolLevel, sortBy, pageSize, page, filters, } = value;
        if (!(schoolRating > 0) && !(schoolRatingMax > 0)) {
            return res.status(400).json({
                message: 'schoolRating or schoolRatingMax is required',
            });
        }
        const rawParams = {
            ...filters,
            resultsPerPage: REPLIERS_INFLATED_PAGE_SIZE,
            pageNum: page,
            listings: true,
        };
        delete rawParams['schoolRating'];
        delete rawParams['schoolRatingMax'];
        delete rawParams['schoolLevel'];
        // Strip UI-only keys + default boardId via the same schema as /listings/search.
        // Without this, raw Filters (listingStatus, listingType, …) 502 at Repliers.
        const { error: filterError, value: repliersParams } = listingSearchSchema.validate(rawParams, {
            stripUnknown: true,
            abortEarly: false,
        });
        if (filterError) {
            return res.status(400).json({ message: filterError.message });
        }
        // Rule 21.19 — one inquiry may not retrieve past 2,500 current or 500 sold.
        const inquiryMax = getInquiryMaxResults(repliersParams);
        const clamped = clampInquiryPagination({ pageNum: page, resultsPerPage: REPLIERS_INFLATED_PAGE_SIZE }, inquiryMax);
        if (!clamped) {
            return res.json({
                listings: [],
                count: inquiryMax,
                page,
                pageSize: 0,
                numPages: 0,
                truncated: true,
                totalBeforeSchoolFilter: 0,
                totalAfterSchoolFilter: 0,
                schoolDataByMlsNumber: {},
            });
        }
        repliersParams.pageNum = clamped.pageNum;
        repliersParams.resultsPerPage = clamped.resultsPerPage;
        // School rating eval needs coordinates; sold ownership needs agent IDs.
        const fields = String(repliersParams.fields || '');
        const fieldSet = new Set(fields.split(',').map((f) => f.trim()).filter(Boolean));
        fieldSet.add('map');
        fieldSet.add('agents');
        repliersParams.fields = [...fieldSet].join(',');
        // ── Club-communities-only tenant scope ──────────────────────────────────
        // Gate school-search listing results to club neighborhoods so that
        // non-club listings never appear in the schools search feature.
        await applyClubCommunityScope(repliersParams);
        let listingsResponse;
        try {
            listingsResponse = await repliersService.listings.search(repliersParams, true);
        }
        catch (err) {
            logger.error({ err, data: { page, pageSize, schoolRating, schoolLevel } }, '[searchWithSchools] upstream search failed');
            return res.status(502).json({ message: 'Upstream search failed' });
        }
        const upstreamListings = listingsResponse.listings || [];
        const rawListings = upstreamListings;
        const evaluated = await Promise.all(rawListings.map(async (listing) => {
            const coords = getListingCoords(listing);
            if (!coords) {
                return { listing, passes: false, best: {} };
            }
            const result = await schoolsLookupService.passesSchoolFilter(coords.lat, coords.lng, { rating: schoolRating, maxRating: schoolRatingMax, level: schoolLevel });
            return {
                listing,
                passes: result.passes,
                best: result.allBest,
            };
        }));
        const filtered = evaluated.filter((e) => e.passes);
        if (sortBy === 'schools') {
            filtered.sort((a, b) => ratingFor(b.best, schoolLevel) - ratingFor(a.best, schoolLevel));
        }
        const sliced = filtered.slice(0, pageSize);
        const schoolDataByMlsNumber = {};
        for (const e of sliced) {
            const mls = e.listing['mlsNumber'];
            if (typeof mls === 'string' && mls) {
                schoolDataByMlsNumber[mls] = summarizeSchools(e.best);
            }
        }
        res.json(capInquiryResponse({
            listings: sliced.map((e) => e.listing),
            count: filtered.length,
            page,
            pageSize,
            numPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
            totalBeforeSchoolFilter: rawListings.length,
            totalAfterSchoolFilter: filtered.length,
            schoolDataByMlsNumber,
        }, inquiryMax));
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=searchWithSchools.js.map