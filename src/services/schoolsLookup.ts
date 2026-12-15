import config from '../config.js'
import _debug from 'debug'
import { repliersHeaders } from '../lib/repliersContext.js'
import { RegionalSchoolCacheModel } from '../models/RegionalSchoolCache.js'

const debug = _debug('repliers:services:schoolsLookup')

export type SchoolLevel = 'elementary' | 'middle' | 'high'
export type SchoolLevelFilter = SchoolLevel | 'any'

export interface School {
  name: string
  rating?: number
  level?: SchoolLevel
  distanceKm?: number
  assigned?: boolean
}

export interface BestSchools {
  elementary?: School
  middle?: School
  high?: School
}

interface CacheEntry {
  expiresAt: number
  schools: School[]
}

interface LiveByRankEntry {
  year?: number
  rankStars?: number
  rankLevel?: string
}

interface LiveBySchoolPayload {
  schoolName?: string
  schoolLevel?: string | null
  schoolType?: string | null
  isAssigned?: boolean | null
  isPrivate?: boolean | null
  metrics?: { rankHistory?: LiveByRankEntry[] } | null
}

interface LiveByLocation {
  locationId?: string
  name?: string
  isAssigned?: boolean
  school?: LiveBySchoolPayload
  map?: { latitude?: string | number; longitude?: string | number }
}

// ~0.005° grid (~550m). Listings on the same block share a cache entry.
const GRID = 200
const TTL_MS = 24 * 60 * 60 * 1000
const FAIL_TTL_MS = 5 * 60 * 1000
/** Pause between the regional sweep's Repliers calls (one call at a time). */
const REGIONAL_CALL_GAP_MS = 500
const REGIONAL_CACHE_KEY = 'south-florida'

/** Repliers answered 429. Never re-sent: Repliers counts every resend. */
class RepliersRateLimitedError extends Error {}

const gridKey = (lat: number, lng: number) =>
  `${Math.round(lat * GRID) / GRID},${Math.round(lng * GRID) / GRID}`

const r4 = (n: number) => Math.round(n * 1e4) / 1e4

const normalizeLevel = (raw: unknown): SchoolLevel | undefined => {
  if (typeof raw !== 'string') return undefined
  const s = raw.toLowerCase()
  if (s.includes('elem') || s.includes('primary')) return 'elementary'
  if (s.includes('middle') || s.includes('junior')) return 'middle'
  if (s.includes('high') || s.includes('secondary') || s.includes('senior'))
    return 'high'
  return undefined
}

const toNum = (v: unknown): number | undefined => {
  if (typeof v === 'number' && !Number.isNaN(v)) return v
  if (typeof v === 'string') {
    const n = Number(v)
    if (!Number.isNaN(n)) return n
  }
  return undefined
}

/** Latest LiveBy rankStars (1–5). Ignores years without stars. */
const latestRankStars = (history: LiveByRankEntry[] | undefined): number | undefined => {
  if (!Array.isArray(history) || !history.length) return undefined
  const sorted = [...history].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
  for (const entry of sorted) {
    const stars = toNum(entry.rankStars)
    if (typeof stars === 'number') return stars
  }
  return undefined
}

/**
 * Search filters use the 1–10 scale (LiveBy rankStars × 2).
 * Stored school ratings stay on the 1–5 rankStars scale, so a filter score
 * is halved before it is compared.
 */
const scoreOutOfTenToStars = (score: number): number => score / 2

const starsWithinRatingBounds = (
  stars: number,
  minScore: number,
  maxScore: number,
): boolean => {
  if (minScore > 0 && stars < scoreOutOfTenToStars(minScore)) return false
  if (maxScore > 0 && stars > scoreOutOfTenToStars(maxScore)) return false
  return true
}

export default class SchoolsLookupService {
  private static cache = new Map<string, CacheEntry>()

  // Regional school cache for polygon-based filtering
  private static regionalSchools: Array<{
    name: string
    level: 'elementary' | 'middle' | 'high'
    rating: number
    lat: number
    lng: number
  }> = []
  private static regionalCacheAge = 0
  // Schools change rarely; the sweep is saved in Mongo and reused for a week.
  private static readonly REGIONAL_TTL_MS = 7 * 24 * 60 * 60 * 1000
  private static refreshingRegional = false

  // Kept for call-site compatibility; LiveBy uses config.repliers directly.
  constructor(_repliers?: unknown) {}

  static _resetCache() {
    SchoolsLookupService.cache.clear()
  }
  static _cacheSize() {
    return SchoolsLookupService.cache.size
  }

  private async fetchLiveByLocations(
    lat: number,
    lng: number,
    extra: Record<string, string>,
  ): Promise<LiveByLocation[]> {
    const params = new URLSearchParams({
      lat: String(r4(lat)),
      long: String(r4(lng)),
      type: 'school',
      source: 'LiveBy',
      resultsPerPage: '20',
      ...extra,
    })
    const url = `${config.repliers.base_url}/locations?${params}`
    const res = await fetch(url, {
      headers: {
        ...repliersHeaders(),
        'Content-Type': 'application/json',
      },
    })
    if (res.status === 429) {
      throw new RepliersRateLimitedError(`LiveBy locations 429 ${params.toString()}`)
    }
    if (!res.ok) {
      debug('LiveBy locations failed %s → %d', params.toString(), res.status)
      return []
    }
    const json = (await res.json()) as { locations?: LiveByLocation[] }
    return Array.isArray(json.locations) ? json.locations : []
  }

  private parseLocations(raw: LiveByLocation[]): School[] {
    return raw
      .map((loc): School | null => {
        const school = loc.school
        const name = loc.name || school?.schoolName || ''
        if (!name) return null
        const level = normalizeLevel(school?.schoolLevel || school?.schoolType)
        const rating = latestRankStars(school?.metrics?.rankHistory)
        const assigned = !!(loc.isAssigned ?? school?.isAssigned)
        const entry: School = { name, assigned }
        if (level) entry.level = level
        if (typeof rating === 'number') entry.rating = rating
        return entry
      })
      .filter((s): s is School => !!s)
  }

  /**
   * Returns qualifying schools from the regional cache (may be empty on first
   * call until background warm finishes).
   */
  async getQualifyingCenters(
    minRating: number,
    level: 'elementary' | 'middle' | 'high' | 'any',
    maxRating = 0,
  ): Promise<Array<{ lat: number; lng: number; radiusKm: number }>> {
    return SchoolsLookupService.regionalSchools
      .filter((s) => {
        if (!starsWithinRatingBounds(s.rating, minRating, maxRating)) return false
        if (level === 'any') return true
        return s.level === level
      })
      .map((s) => ({
        lat: s.lat,
        lng: s.lng,
        radiusKm: s.level === 'elementary' ? 2.5 : s.level === 'middle' ? 3.5 : 5.0,
      }))
  }

  /**
   * Kick off background population of the regional cache. Call on startup.
   * Non-blocking — searches fall back to windowed search until warm.
   */
  warmRegionalCache(): void {
    if (
      SchoolsLookupService.regionalSchools.length > 0 &&
      Date.now() - SchoolsLookupService.regionalCacheAge < SchoolsLookupService.REGIONAL_TTL_MS
    ) return
    if (SchoolsLookupService.refreshingRegional) return
    SchoolsLookupService.refreshingRegional = true
    this._populateRegionalCache()
      .catch((err) => debug('regionalCache warm failed: %O', err))
      .finally(() => { SchoolsLookupService.refreshingRegional = false })
  }

  private async _populateRegionalCache(): Promise<void> {
    // A restart (every deploy) reads the saved sweep instead of re-sending it.
    try {
      const saved = await RegionalSchoolCacheModel.findOne({ key: REGIONAL_CACHE_KEY }).lean()
      const age = saved ? Date.now() - new Date(saved.fetchedAt).getTime() : Infinity
      if (saved && saved.schools.length > 0 && age < SchoolsLookupService.REGIONAL_TTL_MS) {
        SchoolsLookupService.regionalSchools = saved.schools
        SchoolsLookupService.regionalCacheAge = new Date(saved.fetchedAt).getTime()
        debug('regional school cache from Mongo: %d schools', saved.schools.length)
        return
      }
    } catch (err) {
      debug('regional school cache read failed: %O', err)
    }

    // Grid covering South Florida: lat 25.1–27.0, lng -81.0 to -80.0
    // 0.25° spacing gives ~27km × 22km cells; radius=30 (km) with resultsPerPage=50
    const gridPoints: Array<{ lat: number; lng: number }> = []
    for (let lat = 25.15; lat <= 27.0; lat += 0.25) {
      for (let lng = -80.95; lng <= -79.95; lng += 0.3) {
        gridPoints.push({
          lat: Math.round(lat * 100) / 100,
          lng: Math.round(lng * 100) / 100,
        })
      }
    }

    const seen = new Set<string>()
    const result: typeof SchoolsLookupService.regionalSchools = []

    // One call at a time with a pause between calls. On a 429 stop the
    // sweep (nothing saved) rather than re-send; the next restart tries again.
    for (const [i, { lat, lng }] of gridPoints.entries()) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, REGIONAL_CALL_GAP_MS))
      let raw: LiveByLocation[]
      try {
        raw = await this.fetchLiveByLocations(lat, lng, {
          radius: '30',
          resultsPerPage: '50',
        })
      } catch (err) {
        if (err instanceof RepliersRateLimitedError) {
          debug('regional school sweep stopped at point %d: %s', i, err.message)
          return
        }
        continue
      }
      for (const loc of raw) {
        const school = loc.school
        const name = loc.name || school?.schoolName || ''
        if (!name) continue
        const level = normalizeLevel(school?.schoolLevel || school?.schoolType)
        if (!level) continue
        const rating = latestRankStars(school?.metrics?.rankHistory)
        if (typeof rating !== 'number') continue
        const rawLat = toNum(loc.map?.latitude)
        const rawLng = toNum(loc.map?.longitude)
        if (rawLat === undefined || rawLng === undefined) continue
        const key = `${name}|${rawLat}|${rawLng}`
        if (seen.has(key)) continue
        seen.add(key)
        result.push({ name, level, rating, lat: rawLat, lng: rawLng })
      }
    }

    SchoolsLookupService.regionalSchools = result
    SchoolsLookupService.regionalCacheAge = Date.now()
    debug('regional school cache: %d schools', result.length)
    if (result.length === 0) return
    try {
      await RegionalSchoolCacheModel.updateOne(
        { key: REGIONAL_CACHE_KEY },
        { $set: { schools: result, fetchedAt: new Date() } },
        { upsert: true },
      )
    } catch (err) {
      debug('regional school cache save failed: %O', err)
    }
  }

  async getSchoolsAt(lat: number, lng: number): Promise<School[]> {
    const key = gridKey(lat, lng)
    const now = Date.now()
    const hit = SchoolsLookupService.cache.get(key)
    if (hit && hit.expiresAt > now) {
      debug('cache hit %s', key)
      return hit.schools
    }
    if (hit) SchoolsLookupService.cache.delete(key)

    try {
      // Prefer attendance-zone matches (wireframe: assigned schools only for zones).
      let raw = await this.fetchLiveByLocations(lat, lng, {
        pointWithinBoundary: 'true',
      })
      if (!raw.length) {
        raw = await this.fetchLiveByLocations(lat, lng, { radius: '8' })
      }
      const schools = this.parseLocations(raw)
      SchoolsLookupService.cache.set(key, {
        schools,
        expiresAt: now + TTL_MS,
      })
      debug('cache miss %s → %d schools', key, schools.length)
      return schools
    } catch (err) {
      debug('LiveBy lookup failed for %s: %O', key, err)
      SchoolsLookupService.cache.set(key, {
        schools: [],
        expiresAt: now + FAIL_TTL_MS,
      })
      return []
    }
  }

  async getBestSchoolsAt(lat: number, lng: number): Promise<BestSchools> {
    const schools = await this.getSchoolsAt(lat, lng)
    const best: BestSchools = {}

    // Prefer assigned (zoned) schools when both assigned + nearby exist.
    const ranked = [...schools].sort((a, b) => {
      const aA = a.assigned ? 1 : 0
      const bA = b.assigned ? 1 : 0
      if (aA !== bA) return bA - aA
      return (b.rating ?? -Infinity) - (a.rating ?? -Infinity)
    })

    for (const s of ranked) {
      if (!s.level || typeof s.rating !== 'number') continue
      if (!best[s.level]) best[s.level] = s
    }
    return best
  }

  async passesSchoolFilter(
    lat: number,
    lng: number,
    opts: { rating: number; maxRating?: number; level: SchoolLevelFilter },
  ): Promise<{
    passes: boolean
    bestSchool?: School
    bestRating?: number
    allBest: BestSchools
  }> {
    const allBest = await this.getBestSchoolsAt(lat, lng)
    const minScore = opts.rating > 0 ? opts.rating : 0
    const maxScore = opts.maxRating && opts.maxRating > 0 ? opts.maxRating : 0

    let candidate: School | undefined
    if (opts.level === 'any') {
      for (const lvl of ['elementary', 'middle', 'high'] as SchoolLevel[]) {
        const s = allBest[lvl]
        if (s && typeof s.rating === 'number') {
          if (!candidate || (candidate.rating ?? -Infinity) < s.rating) {
            candidate = s
          }
        }
      }
    } else {
      candidate = allBest[opts.level]
    }

    const passes =
      !!candidate &&
      typeof candidate.rating === 'number' &&
      starsWithinRatingBounds(candidate.rating, minScore, maxScore)

    const result: {
      passes: boolean
      bestSchool?: School
      bestRating?: number
      allBest: BestSchools
    } = { passes, allBest }
    if (candidate) result.bestSchool = candidate
    if (candidate && typeof candidate.rating === 'number') {
      result.bestRating = candidate.rating
    }
    return result
  }
}
