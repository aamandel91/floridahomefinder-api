import { Router } from 'express'
import joi from 'joi'
import {
  schoolsLookupService,
  repliersService,
  logger,
} from '../services/instances.js'
import type {
  BestSchools,
  SchoolLevelFilter,
} from '../services/schoolsLookup.js'
import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import { listingSearchSchema } from '../validate/listings.js'
import { optionalAuth } from '../middleware/auth.js'
import {
  capInquiryResponse,
  clampInquiryPagination,
  getInquiryMaxResults,
} from '../services/scrubber/soldGate.js'

const router = Router()

const LEVELS: SchoolLevelFilter[] = ['elementary', 'middle', 'high', 'any']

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
})

const REPLIERS_INFLATED_PAGE_SIZE = 100 // Repliers returns at most 100 rows a page

const toNum = (v: unknown): number | undefined => {
  if (typeof v === 'number' && !Number.isNaN(v)) return v
  if (typeof v === 'string') {
    const n = Number(v)
    if (!Number.isNaN(n)) return n
  }
  return undefined
}

const getListingCoords = (
  listing: Record<string, unknown>,
): { lat: number; lng: number } | null => {
  const map = listing['map'] as Record<string, unknown> | undefined
  if (!map) return null
  const lat = toNum(map['latitude'])
  const lng = toNum(map['longitude'])
  if (typeof lat !== 'number' || typeof lng !== 'number') return null
  return { lat, lng }
}

const summarizeSchools = (best: BestSchools) => {
  const summary: Record<string, { name: string; rating?: number }> = {}
  for (const lvl of ['elementary', 'middle', 'high'] as const) {
    const s = best[lvl]
    if (!s) continue
    const entry: { name: string; rating?: number } = { name: s.name }
    if (typeof s.rating === 'number') entry.rating = s.rating
    summary[lvl] = entry
  }
  return summary
}

const ratingFor = (best: BestSchools, level: SchoolLevelFilter): number => {
  if (level === 'any') {
    let max = -Infinity
    for (const lvl of ['elementary', 'middle', 'high'] as const) {
      const r = best[lvl]?.rating
      if (typeof r === 'number' && r > max) max = r
    }
    return max === -Infinity ? -Infinity : max
  }
  const r = best[level]?.rating
  return typeof r === 'number' ? r : -Infinity
}

router.post('/with-schools', optionalAuth, async (req, res, next) => {
  try {
    const { error, value } = schoolSearchSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ message: error.message })
    }

    const {
      schoolRating,
      schoolRatingMax,
      schoolLevel,
      sortBy,
      pageSize,
      page,
      filters,
    } = value

    if (!(schoolRating > 0) && !(schoolRatingMax > 0)) {
      return res.status(400).json({
        message: 'schoolRating or schoolRatingMax is required',
      })
    }

    const rawParams: Record<string, unknown> = {
      ...filters,
      resultsPerPage: REPLIERS_INFLATED_PAGE_SIZE,
      pageNum: page,
      listings: true,
    }
    delete rawParams['schoolRating']
    delete rawParams['schoolRatingMax']
    delete rawParams['schoolLevel']

    // Strip UI-only keys + default boardId via the same schema as /listings/search.
    // Without this, raw Filters (listingStatus, listingType, …) 502 at Repliers.
    const { error: filterError, value: repliersParams } =
      listingSearchSchema.validate(rawParams, {
        stripUnknown: true,
        abortEarly: false,
      })
    if (filterError) {
      return res.status(400).json({ message: filterError.message })
    }

    // Rule 21.19 — one inquiry may not retrieve past 2,500 current or 500 sold.
    const inquiryMax = getInquiryMaxResults(repliersParams)
    const clamped = clampInquiryPagination(
      { pageNum: page, resultsPerPage: REPLIERS_INFLATED_PAGE_SIZE },
      inquiryMax,
    )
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
      })
    }
    repliersParams.pageNum = clamped.pageNum
    repliersParams.resultsPerPage = clamped.resultsPerPage

    // School rating eval needs coordinates; sold ownership needs agent IDs.
    const fields = String((repliersParams as { fields?: string }).fields || '')
    const fieldSet = new Set(fields.split(',').map((f) => f.trim()).filter(Boolean))
    fieldSet.add('map')
    fieldSet.add('agents')
    ;(repliersParams as { fields: string }).fields = [...fieldSet].join(',')

    // ── Club-communities-only tenant scope ──────────────────────────────────
    // Gate school-search listing results to club neighborhoods so that
    // non-club listings never appear in the schools search feature.
    await applyClubCommunityScope(repliersParams as Record<string, unknown>)

    let listingsResponse
    try {
      listingsResponse = await repliersService.listings.search(
        repliersParams as Parameters<typeof repliersService.listings.search>[0],
        true,
      )
    } catch (err) {
      logger.error(
        { err, data: { page, pageSize, schoolRating, schoolLevel } },
        '[searchWithSchools] upstream search failed',
      )
      return res.status(502).json({ message: 'Upstream search failed' })
    }

    const upstreamListings =
      (listingsResponse.listings as Array<Record<string, unknown>>) || []
    const rawListings = upstreamListings

    const evaluated = await Promise.all(
      rawListings.map(async (listing) => {
        const coords = getListingCoords(listing)
        if (!coords) {
          return { listing, passes: false, best: {} as BestSchools }
        }
        const result = await schoolsLookupService.passesSchoolFilter(
          coords.lat,
          coords.lng,
          { rating: schoolRating, maxRating: schoolRatingMax, level: schoolLevel },
        )
        return {
          listing,
          passes: result.passes,
          best: result.allBest,
        }
      }),
    )

    const filtered = evaluated.filter((e) => e.passes)

    if (sortBy === 'schools') {
      filtered.sort(
        (a, b) => ratingFor(b.best, schoolLevel) - ratingFor(a.best, schoolLevel),
      )
    }

    const sliced = filtered.slice(0, pageSize)
    const schoolDataByMlsNumber: Record<
      string,
      Record<string, { name: string; rating?: number }>
    > = {}
    for (const e of sliced) {
      const mls = e.listing['mlsNumber']
      if (typeof mls === 'string' && mls) {
        schoolDataByMlsNumber[mls] = summarizeSchools(e.best)
      }
    }

    res.json(
      capInquiryResponse(
        {
          listings: sliced.map((e) => e.listing),
          count: filtered.length,
          page,
          pageSize,
          numPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
          totalBeforeSchoolFilter: rawListings.length,
          totalAfterSchoolFilter: filtered.length,
          schoolDataByMlsNumber,
        },
        inquiryMax,
      ),
    )
  } catch (err) {
    next(err)
  }
})

export default router
