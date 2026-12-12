import { Router } from 'express';
import joi from 'joi';
import { optionalAuth } from '../middleware/auth.js';
import { adminSettingsService, listingsService, schoolsLookupService, } from '../services/instances.js';
import ExactSearchService from '../services/exactSearch.js';
import { buildBundledQueries, requiresDescriptionAndAcrossGroups, withoutBundledConflicts, } from '../services/exactSearch.js';
import { listingSearchSchema } from '../validate/listings.js';
import { buildAllowedMap, SOUTH_FL_MAP, } from '../lib/polygonSearch.js';
import { capInquiryResponse, clampInquiryPagination, getInquiryMaxResults, } from '../services/scrubber/soldGate.js';
import { projectSearchResultToFields } from '../services/listingFieldProjection.js';
const router = Router();
const exactSearchService = new ExactSearchService(listingsService, schoolsLookupService);
const tokenSchema = joi.object({
    search: joi.string().required(),
    searchFields: joi.string().required(),
});
const centerSchema = joi.object({
    lat: joi.string().required(),
    long: joi.string().required(),
    radius: joi.number().positive().required(),
});
const zoneSchema = joi.object({
    type: joi.string().valid('exclude').required(),
    coords: joi
        .array()
        .min(3)
        .items(joi.array().length(2).items(joi.number()).required())
        .required(),
});
export const exactRequestSchema = joi.object({
    filters: joi.object().unknown(true).default({}),
    amenitiesAnd: joi.array().items(joi.string()).default([]),
    amenitiesOr: joi.array().items(joi.string()).default([]),
    searchOr: joi.array().items(tokenSchema).default([]),
    searchOrGroups: joi.array().items(joi.array().min(1).items(tokenSchema)).default([]),
    schoolRadiusCenters: joi.array().items(centerSchema).default([]),
    schoolRating: joi.number().min(0).max(10),
    schoolRatingMax: joi.number().min(0).max(10),
    schoolLevel: joi
        .string()
        .valid('elementary', 'middle', 'high', 'any')
        .default('any'),
    excludeZones: joi.array().items(zoneSchema).default([]),
    page: joi.number().integer().positive().default(1),
    // Item 41 — sold inquiries cap at 500; allow up to that for exact search too.
    pageSize: joi.number().integer().positive().max(500).default(24),
    listings: joi.boolean().default(true),
    sortBy: joi.string(),
});
export const handleExactSearch = async (req, res, next) => {
    try {
        const { error, value } = exactRequestSchema.validate(req.body, {
            abortEarly: false,
        });
        if (error)
            return res.status(400).json({ message: error.message });
        const rawFilters = {
            ...value.filters,
            app_state: { user: req.user },
        };
        const { error: filterError, value: filters } = listingSearchSchema.validate(rawFilters, { stripUnknown: true, abortEarly: false });
        if (filterError) {
            return res.status(400).json({ message: filterError.message });
        }
        const inquiryMax = getInquiryMaxResults({ ...filters, ...value.filters });
        if (value.listings !== false) {
            const clamped = clampInquiryPagination({
                pageNum: value.page,
                resultsPerPage: value.pageSize,
            }, inquiryMax);
            if (!clamped) {
                return res.json({
                    count: inquiryMax,
                    listings: [],
                    page: value.page,
                    pageSize: 0,
                    numPages: 0,
                    truncated: true,
                });
            }
            value.page = clamped.pageNum;
            value.pageSize = clamped.resultsPerPage;
        }
        delete filters.app_state;
        const searchArea = await adminSettingsService
            .getSearchAreaConfig()
            .catch(() => null);
        const excludeZones = [
            ...value.excludeZones,
            ...(searchArea?.excludePolygon ?? []).map((coords) => ({
                type: 'exclude',
                coords,
            })),
        ];
        const result = await exactSearchService.search({
            ...value,
            filters,
            appState: { user: req.user },
            excludeZones,
        });
        res.set('Cache-Control', req.user
            ? 'private, max-age=30, stale-while-revalidate=60'
            : 'public, max-age=60, stale-while-revalidate=120');
        // SEO-08: exact search must honor filters.fields the same way /listings/search does.
        const requestedFields = typeof filters.fields === 'string'
            ? filters.fields
            : typeof value.filters?.fields === 'string'
                ? value.filters.fields
                : undefined;
        res.json(projectSearchResultToFields(capInquiryResponse(result, inquiryMax), requestedFields));
    }
    catch (error) {
        next(error);
    }
};
router.post('/exact', optionalAuth, handleExactSearch);
router.post('/with-schools', optionalAuth, handleExactSearch);
const FEATURE_AGGREGATES = [
    'standardStatus',
    'raw.PoolPrivateYN',
    'raw.SeniorCommunityYN',
    'raw.CustomProperty_CustomFields_HousingOlderPersonsAct',
    'raw.CustomProperty_MembershipRequiredYN',
    'raw.PetsAllowedYN',
    'raw.PetsAllowed',
    'raw.Levels',
    'raw.WaterfrontYN',
    'raw.Furnished',
    'raw.View',
    'raw.WaterfrontFeatures',
    'raw.WindowFeatures',
    'raw.ExteriorFeatures',
    'raw.CustomProperty_StormProtection',
    'raw.Appliances',
    'raw.InteriorFeatures',
    'raw.CustomProperty_Restrictions',
    'raw.LotFeatures',
    'raw.CommunityFeatures',
    'raw.PoolFeatures',
    'raw.PatioAndPorchFeatures',
    'raw.MainLevelBedrooms',
    'raw.ListingTerms',
].join(',');
router.post('/feature-counts', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = exactRequestSchema.validate(req.body, {
            abortEarly: false,
        });
        if (error)
            return res.status(400).json({ message: error.message });
        if ((value.schoolRating ?? 0) > 0 || (value.schoolRatingMax ?? 0) > 0) {
            return res.json({ count: 0, aggregates: {}, unsupported: ['schoolRating'] });
        }
        const rawFilters = {
            ...value.filters,
            app_state: { user: req.user },
        };
        const { error: filterError, value: filters } = listingSearchSchema.validate(rawFilters, { stripUnknown: true, abortEarly: false });
        if (filterError) {
            return res.status(400).json({ message: filterError.message });
        }
        delete filters.app_state;
        for (const key of [
            'aggregates',
            'aggregatesUnique',
            'listings',
            'pageNum',
            'resultsPerPage',
            'cluster',
            'clusterFields',
            'clusterPrecision',
            'clusterLimit',
            'clusterListingsThreshold',
        ]) {
            delete filters[key];
        }
        const searchArea = await adminSettingsService
            .getSearchAreaConfig()
            .catch(() => null);
        const exclusions = [
            ...(value.excludeZones ?? []).map((zone) => zone.coords),
            ...(searchArea?.excludePolygon ?? []),
        ];
        if (exclusions.length) {
            const allowedMap = buildAllowedMap(filters.map, exclusions, SOUTH_FL_MAP);
            if (!allowedMap)
                return res.json({ count: 0, aggregates: {} });
            filters.map = allowedMap;
            filters.mapOperator = 'OR';
        }
        // Several public-remarks groups must AND via fan-out; bundled search would
        // overwrite search/searchFields and keep only the last phrase. Exclusions
        // are already clipped into filters.map above — do not re-apply them.
        if (requiresDescriptionAndAcrossGroups(value)) {
            const result = await exactSearchService.search({
                ...value,
                filters,
                appState: { user: req.user },
                excludeZones: [],
                listings: false,
                page: 1,
                pageSize: 1,
            });
            res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=300');
            return res.json({
                count: result.count ?? 0,
                aggregates: {},
                unsupported: ['searchOrGroups.descriptionAnd'],
            });
        }
        const bundled = buildBundledQueries(value);
        const hasSyntheticBranches = value.amenitiesOr.length > 0 ||
            value.schoolRadiusCenters.length > 0 ||
            value.searchOr.length > 0 ||
            value.searchOrGroups.length > 0;
        const params = {
            ...filters,
            ...(bundled.globalAmenities
                ? { amenities: bundled.globalAmenities }
                : {}),
            app_state: { user: req.user },
            listings: false,
            resultsPerPage: 1,
            pageNum: 1,
            aggregates: FEATURE_AGGREGATES,
        };
        const result = (hasSyntheticBranches
            ? await listingsService.searchBundled(withoutBundledConflicts(params, bundled.queries), bundled.queries)
            : await listingsService.search(params));
        res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=300');
        res.json({ count: result.count ?? 0, aggregates: result.aggregates ?? {} });
    }
    catch (error) {
        next(error);
    }
});
export default router;
//# sourceMappingURL=exactSearch.js.map