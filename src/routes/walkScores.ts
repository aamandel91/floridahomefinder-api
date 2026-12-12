import { Router, Request, Response, NextFunction } from 'express'

const router = Router()

// ── Types ─────────────────────────────────────────────────────────────────────

interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Returns distance in metres from the query centre to an OSM element. */
function distToCenter(el: OsmElement, lat: number, lng: number): number {
  const eLat = el.lat ?? el.center?.lat ?? lat
  const eLng = el.lon ?? el.center?.lon ?? lng
  return haversineMeters(lat, lng, eLat, eLng)
}

// ── Score calculation ─────────────────────────────────────────────────────────

/**
 * Walk Score (0–100)
 * Weighted by amenity category and proximity (closer = more points).
 */
function calcWalkScore(elements: OsmElement[], lat: number, lng: number): number {
  let score = 0

  const withDist = elements.map((el) => ({ el, dist: distToCenter(el, lat, lng) }))

  function closest(filter: (el: OsmElement) => boolean): number {
    const matches = withDist.filter((x) => filter(x.el))
    return matches.length === 0 ? Infinity : Math.min(...matches.map((x) => x.dist))
  }

  function count(filter: (el: OsmElement) => boolean, maxDist: number): number {
    return withDist.filter((x) => filter(x.el) && x.dist <= maxDist).length
  }

  const isGrocery = (el: OsmElement) =>
    /supermarket|grocery|convenience|bakery|butcher|deli|greengrocer|food/.test(
      el.tags?.shop ?? ''
    ) ||
    el.tags?.amenity === 'marketplace'

  const isFood = (el: OsmElement) =>
    /restaurant|cafe|bar|pub|fast_food|food_court|ice_cream|bistro/.test(
      el.tags?.amenity ?? ''
    )

  const isShopping = (el: OsmElement) =>
    Boolean(el.tags?.shop) && !isGrocery(el)

  const isServices = (el: OsmElement) =>
    /pharmacy|bank|atm|post_office|laundry|dry_cleaning/.test(el.tags?.amenity ?? '')

  const isHealth = (el: OsmElement) =>
    /hospital|clinic|doctors|dentist|optician/.test(
      el.tags?.amenity ?? el.tags?.healthcare ?? ''
    )

  const isEducation = (el: OsmElement) =>
    /school|college|university|kindergarten|library|language_school/.test(
      el.tags?.amenity ?? ''
    )

  const isPark = (el: OsmElement) =>
    /park|playground|sports_centre|fitness_centre|swimming_pool|pitch/.test(
      el.tags?.leisure ?? ''
    ) || el.tags?.amenity === 'park'

  // ── Grocery: biggest single factor (up to 28 pts) ──
  const nearestGrocery = closest(isGrocery)
  if (nearestGrocery <= 200) score += 28
  else if (nearestGrocery <= 400) score += 22
  else if (nearestGrocery <= 600) score += 16
  else if (nearestGrocery <= 800) score += 10

  // ── Food (restaurants/cafes): up to 22 pts ──
  const foodCount = count(isFood, 800)
  score += Math.min(22, foodCount * 2.5)

  // ── General shopping: up to 12 pts ──
  const shopCount = count(isShopping, 800)
  score += Math.min(12, shopCount * 1.5)

  // ── Services (pharmacy, bank, etc.): up to 10 pts ──
  const servCount = count(isServices, 800)
  score += Math.min(10, servCount * 3)

  // ── Health: up to 8 pts ──
  const healthCount = count(isHealth, 800)
  score += Math.min(8, healthCount * 4)

  // ── Education: up to 8 pts ──
  const edCount = count(isEducation, 800)
  score += Math.min(8, edCount * 4)

  // ── Parks / recreation: up to 8 pts ──
  const parkCount = count(isPark, 800)
  score += Math.min(8, parkCount * 4)

  // ── Variety bonus (up to 4 pts): reward having multiple distinct categories ──
  const cats = [isGrocery, isFood, isShopping, isServices, isHealth, isEducation, isPark]
  const activeCategories = cats.filter((fn) => count(fn, 800) > 0).length
  score += activeCategories * 0.6

  return Math.min(100, Math.round(score))
}

/**
 * Transit Score (0–100)
 * Bus stops and rail stations, weighted by proximity and type.
 */
function calcTransitScore(elements: OsmElement[], lat: number, lng: number): number {
  let score = 0

  const withDist = elements.map((el) => ({ el, dist: distToCenter(el, lat, lng) }))

  const isBusStop = (el: OsmElement) =>
    el.tags?.highway === 'bus_stop' ||
    el.tags?.public_transport === 'stop_position' ||
    el.tags?.public_transport === 'platform'

  const isRail = (el: OsmElement) =>
    /station|halt|tram_stop|subway_entrance|stop/.test(el.tags?.railway ?? '') ||
    /train|subway|tram|light_rail|monorail/.test(el.tags?.public_transport ?? '')

  const isFerry = (el: OsmElement) =>
    el.tags?.amenity === 'ferry_terminal' || el.tags?.public_transport === 'ferry'

  // ── Bus stops ──
  const nearBus = withDist.filter((x) => isBusStop(x.el) && x.dist <= 400).length
  const midBus = withDist.filter((x) => isBusStop(x.el) && x.dist > 400 && x.dist <= 800).length
  score += Math.min(28, nearBus * 6)
  score += Math.min(10, midBus * 2)

  // ── Rail (subway/tram/train) ──
  const nearRail = withDist.filter((x) => isRail(x.el) && x.dist <= 800)
  const midRail = withDist.filter((x) => isRail(x.el) && x.dist > 800 && x.dist <= 1500)
  score += nearRail.length > 0 ? 50 : 0
  score += midRail.length > 0 ? 20 : 0

  // ── Ferry ──
  const nearFerry = withDist.filter((x) => isFerry(x.el) && x.dist <= 1000)
  score += nearFerry.length > 0 ? 10 : 0

  return Math.min(100, Math.round(score))
}

/**
 * Bike Score (0–100)
 * Cycling infrastructure. Adds a flat-terrain base for Florida.
 */
function calcBikeScore(elements: OsmElement[], lat: number, _lng: number): number {
  let score = 0

  // Florida is flat (lat roughly 24–31°N) — strong terrain bonus
  const isFlat = lat >= 24 && lat <= 32
  if (isFlat) score += 20

  const cycleways = elements.filter(
    (el) =>
      el.type === 'way' &&
      (el.tags?.highway === 'cycleway' ||
        el.tags?.cycleway === 'lane' ||
        el.tags?.cycleway === 'track' ||
        el.tags?.cycleway === 'shared_lane' ||
        el.tags?.bicycle === 'designated')
  )

  const bikeParkings = elements.filter((el) => el.tags?.amenity === 'bicycle_parking')

  score += Math.min(60, cycleways.length * 8)
  score += Math.min(10, bikeParkings.length * 2)

  return Math.min(100, Math.round(score))
}

// ── Score → human-readable description ───────────────────────────────────────

function walkDesc(score: number): string {
  if (score >= 90) return "Walker's Paradise"
  if (score >= 70) return 'Very Walkable'
  if (score >= 50) return 'Somewhat Walkable'
  if (score >= 25) return 'Car-Dependent'
  return 'Almost No Walkability'
}

function transitDesc(score: number): string {
  if (score >= 90) return "Rider's Paradise"
  if (score >= 70) return 'Excellent Transit'
  if (score >= 50) return 'Good Transit'
  if (score >= 25) return 'Some Transit'
  return 'Minimal Transit'
}

function bikeDesc(score: number): string {
  if (score >= 90) return "Biker's Paradise"
  if (score >= 70) return 'Very Bikeable'
  if (score >= 50) return 'Bikeable'
  if (score >= 25) return 'Bikeable with Caution'
  return 'Minimal Bike Infra'
}

// ── Overpass query ────────────────────────────────────────────────────────────

// Public Overpass API mirrors. We try them in order and return the first
// successful response. User-Agent is required by kumi.systems.
const OVERPASS_MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const UA = 'FloridaCountryClubHomesApp/1.0 (real-estate search)'

async function queryOverpass(lat: number, lng: number): Promise<OsmElement[]> {
  // Compact single-line query — easier for GET encoding and avoids POST body quirks
  const parts = [
    `node["amenity"~"restaurant|cafe|bar|pub|fast_food|food_court|ice_cream|bistro"](around:800,${lat},${lng})`,
    `node["shop"~"supermarket|grocery|convenience|bakery|butcher|deli|greengrocer"](around:800,${lat},${lng})`,
    `node["shop"](around:800,${lat},${lng})`,
    `node["amenity"~"pharmacy|bank|atm|post_office"](around:800,${lat},${lng})`,
    `node["amenity"~"hospital|clinic|doctors|dentist"](around:800,${lat},${lng})`,
    `node["amenity"~"school|college|university|kindergarten|library"](around:800,${lat},${lng})`,
    `node["leisure"~"park|playground|sports_centre|fitness_centre"](around:800,${lat},${lng})`,
    `node["highway"="bus_stop"](around:1000,${lat},${lng})`,
    `node["railway"~"station|halt|tram_stop|subway_entrance"](around:1500,${lat},${lng})`,
    `node["amenity"="bicycle_parking"](around:800,${lat},${lng})`,
    `way["highway"="cycleway"](around:800,${lat},${lng})`,
    `way["cycleway"~"lane|track|shared_lane"](around:800,${lat},${lng})`,
  ]
  const query = `[out:json][timeout:15];(${parts.join(';')};);out center;`

  let lastError: Error | null = null

  for (const mirror of OVERPASS_MIRRORS) {
    const url = `${mirror}?data=${encodeURIComponent(query)}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 18000)

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': UA },
      })
      clearTimeout(timer)

      if (!res.ok) {
        lastError = new Error(`Overpass ${res.status} (${mirror})`)
        continue // try next mirror
      }

      const json = await res.json() as { elements: OsmElement[] }
      return json.elements ?? []
    } catch (err) {
      clearTimeout(timer)
      lastError = err instanceof Error ? err : new Error(String(err))
      // try next mirror
    }
  }

  throw lastError ?? new Error('All Overpass mirrors failed')
}

// ── Route ─────────────────────────────────────────────────────────────────────

/**
 * GET /walk-scores?lat=&lng=
 *
 * Calculates Walk Score, Transit Score, and Bike Score using free
 * OpenStreetMap data via the Overpass API — no API key required.
 *
 * Cached 7 days (scores are stable for a given location).
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { lat, lng } = req.query as Record<string, string | undefined>

    if (!lat || !lng) {
      return res.status(400).json({ message: 'lat and lng are required' })
    }

    const latNum = parseFloat(lat)
    const lngNum = parseFloat(lng)

    if (isNaN(latNum) || isNaN(lngNum)) {
      return res.status(400).json({ message: 'lat and lng must be numbers' })
    }

    const elements = await queryOverpass(latNum, lngNum)

    const walkScore = calcWalkScore(elements, latNum, lngNum)
    const transitScore = calcTransitScore(elements, latNum, lngNum)
    const bikeScore = calcBikeScore(elements, latNum, lngNum)

    // Build transit route summary from bus stop + rail counts
    const busCount = elements.filter(
      (el) => el.tags?.highway === 'bus_stop' || el.tags?.public_transport === 'stop_position'
    ).length
    const railCount = elements.filter((el) =>
      /station|halt|tram_stop|subway_entrance/.test(el.tags?.railway ?? '')
    ).length
    const transitSummary =
      busCount > 0 || railCount > 0
        ? [
            busCount > 0 ? `${busCount} bus stop${busCount !== 1 ? 's' : ''}` : '',
            railCount > 0 ? `${railCount} rail station${railCount !== 1 ? 's' : ''}` : '',
          ]
            .filter(Boolean)
            .join(', ') + ' nearby'
        : null

    res.set('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400') // 7 days
    res.json({
      walk: {
        score: walkScore,
        description: walkDesc(walkScore),
        link: null,
      },
      transit: {
        score: transitScore,
        description: transitDesc(transitScore),
        summary: transitSummary,
      },
      bike: {
        score: bikeScore,
        description: bikeDesc(bikeScore),
      },
    })
  } catch (err) {
    next(err)
  }
})

export default router
