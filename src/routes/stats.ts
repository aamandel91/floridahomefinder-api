import { Router } from 'express'
import {
  statsCommunitiesSchema,
  statsCountySchema,
  statsCitySchema,
  statsWidgetsSchema,
  countySlugToName,
} from '../validate/stats.js'
import { optionalAuth } from '../middleware/auth.js'
import { statsService } from '../services/instances.js'
import { applyClubHeadlineToMarketStats } from '../services/stats.js'
import { MlsCityModel } from '../models/City.js'
import { activeCities, slugify } from '../config/activeMarkets.js'
import { findPublishedClubBySlug } from '../lib/findPublishedClubBySlug.js'
import { applyClubSupplyVisibility } from '../config/clubMarketFlags.js'

const router = Router()

function isFilteredStats(value: {
  class?: string[]
  style?: string[]
  minPrice?: number
  neighborhood?: string[]
}): boolean {
  return !!(
    value.class?.length ||
    value.style?.length ||
    value.neighborhood?.length ||
    value.minPrice != null
  )
}

router.get('/widgets', optionalAuth, async (req, res, next) => {
  try {
    const { error, value } = statsWidgetsSchema.validate({ ...req.query })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const result = await statsService.widgets(value)
    if (result && typeof result === 'object' && 'expires' in result) {
      res.set('Cache-Control', `private, max-age = ${result.expires}`)
      res.json(result.result)
    } else {
      res.json(result)
    }
  } catch (err) {
    next(err)
  }
})

router.get('/communities', async (req, res, next) => {
  try {
    const { error, value } = statsCommunitiesSchema.validate({ ...req.query })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.set('Cache-Control', 'private, max-age = 86400')
    const body = statsService.getCommunities(value)
    if (!body) {
      return res.status(204).send()
    }
    res.json(body)
  } catch (err) {
    next(err)
  }
})

router.get('/county/:countySlug', async (req, res, next) => {
  try {
    const { error, value } = statsCountySchema.validate({ countySlug: req.params.countySlug, ...req.query })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const countyName = countySlugToName(value.countySlug)
    if (!countyName) {
      return res.status(404).json({ message: 'County not found' })
    }
    const filtered = isFilteredStats(value)
    const result = await statsService.countyStats(
      countyName,
      value.countySlug,
      value.class,
      value.style,
      { minPrice: value.minPrice, neighborhood: value.neighborhood }
    )
    // Filtered responses always bypass browser/CDN cache — each filter
    // combination hits Repliers fresh so stale cached data is never served.
    const cacheHeader = filtered
      ? 'no-store'
      : 'public, max-age=86400, s-maxage=86400'
    res.set('Cache-Control', cacheHeader)
    if (result && typeof result === 'object' && 'expires' in result) {
      res.json(result.result)
    } else {
      res.json(result)
    }
  } catch (err) {
    next(err)
  }
})

/**
 * GET /api/stats/city/:citySlug
 * Same MarketStatsResult shape as county — one computation, never two sources.
 */
router.get('/city/:citySlug', async (req, res, next) => {
  try {
    const { error, value } = statsCitySchema.validate({
      citySlug: req.params.citySlug,
      ...req.query,
    })
    if (error) {
      return res.status(400).json({ message: error.message })
    }

    // A city in the active-markets list has stats even before
    // city-page-data-sync has written its City doc (or after a sync miss).
    const city =
      (await MlsCityModel.findOne({
        slug: value.citySlug,
        status: 'published',
      })
        .select('name slug')
        .lean()) ??
      activeCities
        .map((c) => ({ name: c.name, slug: slugify(c.name) }))
        .find((c) => c.slug === value.citySlug)

    if (!city) {
      return res.status(404).json({ message: 'City not found' })
    }

    const filtered = isFilteredStats(value)
    const result = await statsService.cityStats(
      city.name,
      city.slug,
      value.class,
      value.style,
      { minPrice: value.minPrice, neighborhood: value.neighborhood }
    )

    const cacheHeader = filtered
      ? 'no-store'
      : 'public, max-age=86400, s-maxage=86400'
    res.set('Cache-Control', cacheHeader)
    if (result && typeof result === 'object' && 'expires' in result) {
      res.json(result.result)
    } else {
      res.json(result)
    }
  } catch (err) {
    next(err)
  }
})

/**
 * GET /api/stats/negotiation?city=boca-raton | county=palm-beach-county | zip=33486
 * Buyer "room to negotiate" stats. Aggregates only, homes only, both boards.
 */
router.get('/negotiation', async (req, res, next) => {
  try {
    const citySlug = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : ''
    const countySlug = typeof req.query.county === 'string' ? req.query.county.trim().toLowerCase() : ''
    const zip = typeof req.query.zip === 'string' ? req.query.zip.trim() : ''

    let result
    if (zip) {
      if (!/^\d{5}$/.test(zip)) {
        return res.status(400).json({ message: 'zip must be 5 digits' })
      }
      result = await statsService.buyerNegotiation('zip', zip, zip, { zip: [zip] })
    } else if (countySlug) {
      const countyName = countySlugToName(countySlug)
      if (!countyName) {
        return res.status(404).json({ message: 'County not found' })
      }
      result = await statsService.buyerNegotiation('county', countyName, countySlug, {
        area: [countyName],
      })
    } else if (citySlug) {
      const city =
        (await MlsCityModel.findOne({ slug: citySlug, status: 'published' })
          .select('name slug')
          .lean()) ??
        activeCities
          .map((c) => ({ name: c.name, slug: slugify(c.name) }))
          .find((c) => c.slug === citySlug)
      if (!city) {
        return res.status(404).json({ message: 'City not found' })
      }
      result = await statsService.buyerNegotiation('city', city.name, city.slug, {
        city: [city.name],
      })
    } else {
      return res.status(400).json({ message: 'city, county or zip is required' })
    }

    res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400')
    res.json(result)
  } catch (err) {
    next(err)
  }
})

/**
 * GET /api/stats/club/:slug
 * Same MarketStatsResult shape as city and county, scoped to the club boundary.
 */
router.get('/club/:slug', async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase()
    if (!slug) {
      return res.status(400).json({ message: 'Club slug is required' })
    }

    const club = await findPublishedClubBySlug(slug)
    if (!club) {
      return res.status(404).json({ message: 'Club not found' })
    }

    const result = await statsService.clubStats(club)
    const queryActive = Number(req.query.activeCount)
    if (Number.isFinite(queryActive) && queryActive >= 0) {
      applyClubHeadlineToMarketStats(result, {
        activeCount: Math.round(queryActive),
      })
    }
    applyClubSupplyVisibility(result)
    res.set('Cache-Control', 'public, max-age=900, s-maxage=900')
    res.json(result)
  } catch (err) {
    next(err)
  }
})

export default router
