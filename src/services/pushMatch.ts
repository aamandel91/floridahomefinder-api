/**
 * Does a new listing match a saved search? Used by push alerts, which check
 * one feed of new listings against every push-enabled search in memory (one
 * Repliers call per run, however many buyers). Conservative: a search with a
 * filter we can't check here returns null and gets no push; its daily email
 * still covers it.
 */

type Raw = Record<string, unknown>
type Zone = { type?: string; coords?: number[][] }

/** Keys that never narrow the results, or are labels only. */
const NEUTRAL = new Set([
  'sortBy', 'pageNum', 'listings', 'coverImage', 'imageSearchItems', 'locationNames',
  'location', 'app_state', 'layout',
])
const NEUTRAL_VALUES = new Set(['any', 'allListings', 'all'])

function empty(v: unknown): boolean {
  if (v == null || v === '' || v === false || v === 0) return true
  if (Array.isArray(v)) return v.length === 0
  return typeof v === 'string' && NEUTRAL_VALUES.has(v)
}

const list = (v: unknown) => (Array.isArray(v) ? v : [v]).map((x) => String(x).trim().toLowerCase()).filter(Boolean)
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const TYPE_WORDS: Record<string, RegExp> = {
  residential: /single|detached|residential|house/i,
  condo: /condo|co-?op|apartment/i,
  townhome: /town/i,
  villa: /villa/i,
}

type Check = (l: Raw) => boolean

/** Build a matcher for a search, or null if it uses a filter we can't check. */
export function buildPushMatcher(filters: Raw, polygons: Zone[] = []): Check | null {
  const checks: Check[] = []
  const addr = (l: Raw) => (l['address'] || {}) as Raw
  const det = (l: Raw) => (l['details'] || {}) as Raw

  for (const [key, value] of Object.entries(filters || {})) {
    if (NEUTRAL.has(key) || empty(value)) continue
    switch (key) {
      case 'listingStatus':
        if (value !== 'active') return null
        break
      case 'listingType': {
        const re = TYPE_WORDS[String(value)]
        if (!re) return null
        checks.push((l) => re.test(`${det(l)['propertyType'] ?? ''} ${det(l)['style'] ?? ''}`))
        break
      }
      case 'city':
      case 'neighborhood':
      case 'zip': {
        const want = new Set(list(value))
        const field = key === 'zip' ? 'zip' : key
        checks.push((l) => want.has(String(addr(l)[field] ?? '').trim().toLowerCase()))
        break
      }
      case 'style': {
        const want = list(value)
        checks.push((l) => want.some((w) => String(det(l)['style'] ?? '').toLowerCase().includes(w)))
        break
      }
      case 'minPrice':
      case 'maxPrice':
      case 'minBeds':
      case 'maxBeds':
      case 'minBaths':
      case 'minSqft':
      case 'maxSqft': {
        const limit = num(value)
        if (limit === undefined) return null
        const read = (l: Raw) =>
          key.endsWith('Price') ? num(l['listPrice'])
            : key.endsWith('Beds') ? num(det(l)['numBedrooms'])
              : key.endsWith('Baths') ? num(det(l)['numBathrooms'])
                : num(det(l)['sqft'])
        const isMin = key.startsWith('min')
        checks.push((l) => {
          const v = read(l)
          return v !== undefined && (isMin ? v >= limit : v <= limit)
        })
        break
      }
      case 'waterfront':
        if (value !== 'Y') return null
        checks.push((l) => String(det(l)['waterfront'] ?? '').toUpperCase().startsWith('Y'))
        break
      default:
        return null
    }
  }

  const include = polygons.filter((z) => z.type !== 'exclude' && Array.isArray(z.coords) && z.coords.length > 2)
  const exclude = polygons.filter((z) => z.type === 'exclude' && Array.isArray(z.coords) && z.coords.length > 2)
  if (include.length || exclude.length) {
    checks.push((l) => {
      const map = (l['map'] || {}) as Raw
      const lat = num(map['latitude'])
      const lng = num(map['longitude'])
      if (lat === undefined || lng === undefined) return false
      if (include.length && !include.some((z) => pointInRing(lng, lat, z.coords!))) return false
      return !exclude.some((z) => pointInRing(lng, lat, z.coords!))
    })
  }
  return (l) => checks.every((c) => c(l))
}

/** True between 7:00 AM and 9:59 PM Eastern. */
export function inPushHours(now = new Date()): boolean {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' }).format(now),
  )
  return hour >= 7 && hour < 22
}
