import { Router, Request, Response, NextFunction } from 'express'
import config from '../config.js'
import { activeCities, activeCounties, mlsPlaceName, slugify } from '../config/activeMarkets.js'
import { parseCityPageSettings } from '../lib/cityPageSettings.js'
import { MlsCityModel } from '../models/City.js'
import { repliersListings } from '../services/instances.js'
import { RplStandardStatus, RplType } from '../types/repliers.js'

/**
 * Admin > Cities on the general (FHF) tenant: the city pages the site already
 * has (MLS `cities` docs from the nightly city-page-data-sync), the settings
 * an admin can layer on top of them, and adding a city from the MLS list.
 *
 * Every route here is admin-only (mounted behind requireAdminApi).
 */
const router = Router()

const LIST_FIELDS =
  'name slug county listingCount listingCountUpdatedAt pageDataUpdatedAt featured orderIndex hidden addedByAdmin heroImageUrl intro lifestyle metaTitle metaDescription status'

type CityRow = {
  slug: string
  name: string
  county: string
  listingCount: number
  listingCountUpdatedAt: Date | null
  pageDataUpdatedAt: Date | null
  featured: boolean
  orderIndex: number
  hidden: boolean
  addedByAdmin: boolean
  hasPhoto: boolean
  hasIntro: boolean
  /** An admin guide with at least one section or place. */
  hasGuide: boolean
  /** An admin guide with nothing in it: the page shows no guide, not even the built-in one. */
  guideOff: boolean
  hasGoogleTitle: boolean
  /** False when a built-in city has no doc yet (the nightly sync never saved it). */
  synced: boolean
}

// GET /city-pages-admin — every city page the site has, plus built-in cities
// the sync has not saved yet.
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const docs = await MlsCityModel.find({ status: 'published' }).select(LIST_FIELDS).lean()
    const rows: CityRow[] = docs.map((d) => ({
      slug: d.slug,
      name: d.name,
      county: d.county,
      listingCount: d.listingCount ?? 0,
      listingCountUpdatedAt: d.listingCountUpdatedAt ?? null,
      pageDataUpdatedAt: d.pageDataUpdatedAt ?? null,
      featured: d.featured === true,
      orderIndex: d.orderIndex ?? 0,
      hidden: d.hidden === true,
      addedByAdmin: d.addedByAdmin === true,
      hasPhoto: Boolean(d.heroImageUrl),
      hasIntro: Boolean(d.intro),
      hasGuide: Boolean(d.lifestyle?.guide?.length || d.lifestyle?.thingsToDo?.length),
      guideOff: Boolean(d.lifestyle) && !(d.lifestyle?.guide?.length || d.lifestyle?.thingsToDo?.length),
      hasGoogleTitle: Boolean(d.metaTitle || d.metaDescription),
      synced: true,
    }))
    const known = new Set(rows.map((r) => r.slug))
    for (const c of activeCities) {
      const slug = slugify(c.name)
      if (known.has(slug)) continue
      rows.push({
        slug,
        name: c.name,
        county: c.county,
        listingCount: 0,
        listingCountUpdatedAt: null,
        pageDataUpdatedAt: null,
        featured: false,
        orderIndex: 0,
        hidden: false,
        addedByAdmin: false,
        hasPhoto: false,
        hasIntro: false,
        hasGuide: false,
        guideOff: false,
        hasGoogleTitle: false,
        synced: false,
      })
    }
    res.json({ cities: rows })
  } catch (err) {
    next(err)
  }
})

// ── Add a city: MLS cities with homes for sale that have no page yet ────────

type Candidate = { name: string; county: string; count: number }
let candidateCache: { at: number; rows: Candidate[] } | null = null
const CANDIDATE_TTL_MS = 60 * 60 * 1000

async function mlsCityCounts(): Promise<Candidate[]> {
  if (candidateCache && Date.now() - candidateCache.at < CANDIDATE_TTL_MS) return candidateCache.rows
  const boardIds = config.settings.defaults.boardId
  const toTitle = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim()
  const byName = new Map<string, Candidate>()
  for (const county of activeCounties) {
    const result = (await repliersListings.search(
      {
        area: [county],
        type: [RplType.Sale],
        standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
        boardId: boardIds,
        listings: false,
        resultsPerPage: 1,
        aggregates: 'address.city',
      } as unknown as Parameters<typeof repliersListings.search>[0],
      false,
    )) as unknown as {
      aggregates?: { 'address.city'?: Record<string, number>; address?: { city?: Record<string, number> } }
    }
    const agg = result.aggregates?.['address.city'] ?? result.aggregates?.address?.city ?? {}
    for (const [raw, count] of Object.entries(agg)) {
      const name = toTitle(raw)
      if (!name || !(Number(count) > 0)) continue
      // A city that spans two counties is listed under the one with more homes.
      const prev = byName.get(name.toLowerCase())
      if (!prev || prev.count < Number(count)) byName.set(name.toLowerCase(), { name, county, count: Number(count) })
    }
  }
  const rows = [...byName.values()].sort((a, b) => b.count - a.count)
  candidateCache = { at: Date.now(), rows }
  return rows
}

// GET /city-pages-admin/candidates — MLS cities in the five counties with no page yet.
router.get('/candidates', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const existing = await MlsCityModel.find({}).select('name slug').lean()
    const taken = new Set(existing.map((c) => c.slug))
    for (const c of activeCities) {
      taken.add(slugify(c.name))
      // The MLS spells some cities without periods (Port St Lucie).
      taken.add(slugify(mlsPlaceName(c.name)))
    }
    const rows = (await mlsCityCounts()).filter((c) => !taken.has(slugify(c.name)))
    res.json({ candidates: rows })
  } catch (err) {
    next(err)
  }
})

// POST /city-pages-admin — add a city from the MLS list. Body: { name, county }
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    const county = typeof req.body?.county === 'string' ? req.body.county.trim() : ''
    if (!name || name.length > 60) {
      res.status(400).json({ message: 'Pick a city from the list.' })
      return
    }
    if (!activeCounties.includes(county)) {
      res.status(400).json({ message: `County must be one of: ${activeCounties.join(', ')}.` })
      return
    }
    const slug = slugify(name)
    if (await MlsCityModel.exists({ slug })) {
      res.status(409).json({ message: `${name} already has a page.` })
      return
    }
    const match = (await mlsCityCounts()).find((c) => c.name.toLowerCase() === name.toLowerCase())
    if (!match) {
      res.status(400).json({ message: `The MLS has no homes for sale in "${name}" right now.` })
      return
    }
    const now = new Date()
    const doc = await MlsCityModel.create({
      name: match.name,
      slug,
      county,
      state: 'Florida',
      listingCount: match.count,
      listingCountUpdatedAt: now,
      featured: false,
      orderIndex: 0,
      status: 'published',
      hidden: false,
      addedByAdmin: true,
    })
    res.status(201).json({ city: { slug: doc.slug, name: doc.name, county: doc.county } })
  } catch (err) {
    next(err)
  }
})

// GET /city-pages-admin/:slug — the editable settings of one city page.
router.get('/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = await MlsCityModel.findOne({ slug: req.params.slug }).select(LIST_FIELDS).lean()
    if (!city) {
      res.status(404).json({ message: 'This city has no page data yet. It appears after the nightly update.' })
      return
    }
    res.json({
      city: {
        slug: city.slug,
        name: city.name,
        county: city.county,
        listingCount: city.listingCount ?? 0,
        pageDataUpdatedAt: city.pageDataUpdatedAt ?? null,
        featured: city.featured === true,
        orderIndex: city.orderIndex ?? 0,
        hidden: city.hidden === true,
        addedByAdmin: city.addedByAdmin === true,
        heroImageUrl: city.heroImageUrl ?? '',
        intro: city.intro ?? '',
        lifestyle: city.lifestyle ?? null,
        metaTitle: city.metaTitle ?? '',
        metaDescription: city.metaDescription ?? '',
      },
    })
  } catch (err) {
    next(err)
  }
})

// PUT /city-pages-admin/:slug — save settings. Only keys in the body change.
router.put('/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = parseCityPageSettings(req.body)
    if ('message' in parsed) {
      res.status(400).json({ message: parsed.message })
      return
    }
    const { $set, $unset } = parsed.update
    const update: Record<string, unknown> = {}
    if (Object.keys($set).length) update.$set = $set
    if (Object.keys($unset).length) update.$unset = $unset
    const city = await MlsCityModel.findOneAndUpdate({ slug: req.params.slug }, update, { returnDocument: 'after' })
      .select('slug')
      .lean()
    if (!city) {
      res.status(404).json({ message: 'This city has no page data yet. It appears after the nightly update.' })
      return
    }
    res.json({ ok: true, slug: city.slug })
  } catch (err) {
    next(err)
  }
})

// DELETE /city-pages-admin/:slug — remove a city an admin added. Built-in
// cities stay (hide them instead).
router.delete('/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = await MlsCityModel.findOne({ slug: req.params.slug }).select('addedByAdmin').lean()
    if (!city) {
      res.status(404).json({ message: 'City not found.' })
      return
    }
    if (!city.addedByAdmin) {
      res.status(400).json({ message: "Built-in cities can't be removed. Hide the page instead." })
      return
    }
    await MlsCityModel.deleteOne({ slug: req.params.slug })
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
