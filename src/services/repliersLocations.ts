import config from '../config.js'
import { AdminSettingModel } from '../models/AdminSetting.js'
import { SEARCH_AREA_KEY } from '../types/searchArea.js'
import { DEFAULT_SEARCH_AREA_BOUNDS } from '../lib/searchAreaBounds.js'
import { repliersHeaders } from '../lib/repliersContext.js'

/**
 * Location data backed by the Repliers API.
 *
 * A single Repliers listings aggregates request is made, filtered by the
 * admin-configured search area (priority order):
 *   1. Admin-drawn includePolygon  → map= filter
 *   2. selectedCounties            → area= filter (one param per county)
 *   3. Bounding box fallback       → map= rectangular polygon
 *
 * City and zip data come directly from the aggregation — no separate
 * /locations API call, no intersection, no extra requests.
 */

interface SearchAreaBounds {
  minLng: number
  maxLng: number
  minLat: number
  maxLat: number
}

interface SearchAreaSettings {
  bounds: SearchAreaBounds
  selectedCounties: string[]
  includePolygon: [number, number][][] | null
}

async function loadSearchAreaSettings(): Promise<SearchAreaSettings> {
  try {
    if (config.app.disable_persistence) {
      return { bounds: DEFAULT_SEARCH_AREA_BOUNDS, selectedCounties: [], includePolygon: null }
    }
    const record = await AdminSettingModel.findOne({ key: SEARCH_AREA_KEY }).lean()
    const value = record?.value as {
      bounds?: SearchAreaBounds
      selectedCounties?: string[]
      includePolygon?: [number, number][][] | null
    } | undefined
    return {
      bounds: value?.bounds ?? DEFAULT_SEARCH_AREA_BOUNDS,
      selectedCounties: Array.isArray(value?.selectedCounties) ? value!.selectedCounties! : [],
      includePolygon: value?.includePolygon ?? null,
    }
  } catch {
    return { bounds: DEFAULT_SEARCH_AREA_BOUNDS, selectedCounties: [], includePolygon: null }
  }
}

function boundsToMapParam(b: SearchAreaBounds): string {
  return JSON.stringify([[
    [b.minLng, b.maxLat],
    [b.maxLng, b.maxLat],
    [b.maxLng, b.minLat],
    [b.minLng, b.minLat],
    [b.minLng, b.maxLat],
  ]])
}

function closeRing(ring: [number, number][]): [number, number][] {
  if (!ring.length) return ring
  const [fx, fy] = ring[0]
  const [lx, ly] = ring[ring.length - 1]
  return fx === lx && fy === ly ? ring : [...ring, ring[0]]
}

const toTitleCase = (s: string): string =>
  s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim()

export interface CityLocation {
  id: number
  name: string
  county: string
}

export interface ZipLocation {
  id: number
  zip: string
  city: string
  county: string
}

export interface NeighborhoodLocation {
  id: number
  name: string
  city: string
  county: string
  /** Active listing count from Repliers aggregates — used to prioritise generation. */
  activeCount: number
}

interface CachedData {
  cities: CityLocation[]
  zips: ZipLocation[]
  expiresAt: number
}

export class RepliersLocationsService {
  private cache: CachedData | null = null
  private readonly cacheTtlMs = 24 * 60 * 60 * 1000

  get repliersHeaders(): Record<string, string> {
    return {
      ...repliersHeaders(),
      'Content-Type': 'application/json',
    }
  }

  /** Immediately evict the in-memory cache (call after search-area config changes). */
  clearCache(): void {
    this.cache = null
  }

  /**
   * Build URLSearchParams containing only the geographic constraints for the
   * configured search area (counties + polygon, or bounds fallback).
   * Exposed so other routes can include the same constraints in their own requests.
   */
  async buildGeoParams(): Promise<URLSearchParams> {
    const settings = await loadSearchAreaSettings()
    const params = new URLSearchParams()
    for (const county of settings.selectedCounties) {
      params.append('area', county)
    }
    if (settings.includePolygon?.length) {
      params.append('map', JSON.stringify([closeRing(settings.includePolygon[0])]))
    } else if (!settings.selectedCounties.length) {
      params.append('map', boundsToMapParam(settings.bounds))
    }
    return params
  }

  /**
   * One Repliers aggregates request scoped to the configured search area.
   * Counties (area=) and polygon (map=) are applied together — Repliers ANDs them.
   * Falls back to a bounding-box map= only when neither is configured.
   */
  private async fetchAggregates(): Promise<{ cities: CityLocation[]; zips: ZipLocation[] }> {
    const now = Date.now()
    if (this.cache && this.cache.expiresAt > now) {
      return { cities: this.cache.cities, zips: this.cache.zips }
    }

    const params = await this.buildGeoParams()
    params.set('aggregates', 'address.city,address.zip')
    params.set('listings', 'false')
    params.set('status', 'A')

    const url = `${config.repliers.base_url}/listings?${params.toString()}`

    const res = await fetch(url, { headers: this.repliersHeaders })
    if (!res.ok) {
      throw new Error(`Repliers aggregates request failed: ${res.status} ${res.statusText}`)
    }
    const json = await res.json() as {
      aggregates?: { address?: { city?: Record<string, number>; zip?: Record<string, number> } }
    }
    const addr = json.aggregates?.address ?? {}

    // Join city → county from the active South Florida market map when known.
    // Repliers city aggregates do not include county; never leave a fabricated label.
    const { activeCities } = await import('../config/activeMarkets.js')
    const cityCounty = new Map(
      activeCities.map((c) => [c.name.toLowerCase(), c.county] as const),
    )

    const cities: CityLocation[] = Object.keys(addr.city ?? {})
      .filter(Boolean)
      .map(toTitleCase)
      .filter(Boolean)
      .sort()
      .map((name, idx) => ({
        id: idx + 1,
        name,
        county: cityCounty.get(name.toLowerCase()) ?? '',
      }))

    const zips: ZipLocation[] = Object.keys(addr.zip ?? {})
      .map((z) => z.trim())
      .filter((z) => /^\d{5}$/.test(z))
      .sort()
      .map((zip, idx) => ({ id: idx + 1, zip, city: '', county: '' }))

    this.cache = { cities, zips, expiresAt: now + this.cacheTtlMs }
    return { cities, zips }
  }

  async getCities(): Promise<CityLocation[]> {
    return (await this.fetchAggregates()).cities
  }

  async getCitiesByIds(ids: number[]): Promise<CityLocation[]> {
    const set = new Set(ids)
    return (await this.getCities()).filter((c) => set.has(c.id))
  }

  /**
   * County names + active listing counts from Repliers, scoped to the given
   * board IDs. Used by the search-area admin page.
   */
  async getCounties(boardIds: number[]): Promise<{ name: string; count: number }[]> {
    const results = await Promise.all(
      boardIds.map(async (id) => {
        const url =
          `${config.repliers.base_url}/listings?` +
          `aggregates=address.area&listings=false&status=A&boardId=${id}`
        const res = await fetch(url, { headers: this.repliersHeaders })
        if (!res.ok) return {} as Record<string, number>
        const json = await res.json() as {
          aggregates?: { address?: { area?: Record<string, number> } }
        }
        return json.aggregates?.address?.area ?? {}
      })
    )
    const merged = new Map<string, number>()
    for (const record of results) {
      for (const [name, count] of Object.entries(record)) {
        if (!name || typeof count !== 'number') continue
        merged.set(name, (merged.get(name) ?? 0) + count)
      }
    }
    const { toCanonicalFloridaCounty } = await import('../lib/floridaCounties.js')
    // Collapse St./Saint variants onto the canonical FL name; drop non-FL areas.
    const byCanonical = new Map<string, number>()
    for (const [raw, count] of merged.entries()) {
      if (!raw || raw.startsWith('5') || raw === 'Other') continue
      const canonical = toCanonicalFloridaCounty(raw)
      if (!canonical) continue
      byCanonical.set(canonical, (byCanonical.get(canonical) ?? 0) + count)
    }
    return Array.from(byCanonical.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
  }

  async getZipCodes(): Promise<ZipLocation[]> {
    return (await this.fetchAggregates()).zips
  }

  async getZipCodesByIds(ids: number[]): Promise<ZipLocation[]> {
    const set = new Set(ids)
    return (await this.getZipCodes()).filter((z) => set.has(z.id))
  }

  /**
   * One Repliers aggregates request for neighborhoods, scoped to the configured
   * search area (counties + polygon) and optionally a specific city.
   *
   * Junk MLS values (plat descriptions, parcels, rare entries) are filtered out.
   */
  async getNeighborhoods(cityFilter?: string): Promise<NeighborhoodLocation[]> {
    const settings = await loadSearchAreaSettings()
    const params = new URLSearchParams({
      aggregates: 'address.neighborhood',
      listings: 'false',
      status: 'A',
    })

    for (const county of settings.selectedCounties) {
      params.append('area', county)
    }

    if (settings.includePolygon?.length) {
      params.append('map', JSON.stringify([closeRing(settings.includePolygon[0])]))
    } else if (!settings.selectedCounties.length) {
      params.append('map', boundsToMapParam(settings.bounds))
    }

    if (cityFilter) {
      params.append('city', cityFilter)
    }

    const url = `${config.repliers.base_url}/listings?${params.toString()}`
    const res = await fetch(url, { headers: this.repliersHeaders })
    if (!res.ok) {
      throw new Error(`Repliers neighborhoods request failed: ${res.status} ${res.statusText}`)
    }
    const json = await res.json() as {
      aggregates?: { address?: { neighborhood?: Record<string, number> } }
    }
    const aggs = json.aggregates?.address?.neighborhood ?? {}

    const toTitle = (s: string) =>
      s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim()

    const JUNK_EXACT = new Set([
      'n/a', 'na', 'none', 'n a', 'residential', 'unincorporated', 'unknown', 'other', 'misc',
    ])
    // Filters: starts with digit, contains MLS zone codes (semicolons), short Pb codes (Pb02),
    // and existing plat/tract/parcel/replat patterns.
    const JUNK_PATTERN =
      /^\d|[;]|^pb\d|\bpud\s+plat|\bpud\s+pl\s*\d|\btr\s+[a-z0-9]{1,3}$|\bpar\s+[a-z0-9]{1,3}$|\badd\s+\d+$|\bunrec\b|\bft\s+of\b|\breplat\b|\b(i{1,3}|iv|vi{0,3}|ix|x{1,3}|[a-z])\s+condo$/i

    // Strip trailing Sec/Ph/Unit/Plat/Add/Tract qualifiers and lone numbers so that
    // "Boca Chase Sec 1" and "Boca Chase Sec 2" both collapse to "Boca Chase".
    const normalize = (s: string): string => {
      let n = s
      for (let i = 0; i < 4; i++) {
        const prev = n
        n = n
          .replace(/\s+(sec(tion)?|ph(ase)?|unit|plat|add(ition)?|tract|tr)\b.*/i, '')
          .replace(/\s+no\.?\s*\d+$/i, '')
          .replace(/\s+#\s*\S+$/, '')
          .replace(/\s+\d+[a-f]?(-\d+[a-f]?)?$/i, '')
          .replace(/\s*[&,/]+$/, '')
          .trim()
        if (n === prev || n.length < 3) break
      }
      return n || s
    }

    // Filter junk entries, preserve active counts.
    const filteredWithCounts: Array<[string, number]> = Object.entries(aggs)
      .filter(([raw]) => {
        const trimmed = (raw as string).trim()
        if (!trimmed) return false
        const lower = trimmed.toLowerCase()
        if (JUNK_EXACT.has(lower)) return false
        // Drop entries where the neighborhood is literally the city name
        if (cityFilter && lower === cityFilter.toLowerCase()) return false
        if (JUNK_PATTERN.test(trimmed)) return false
        return true
      })
      .map(([raw, count]) => [(raw as string).trim(), count as number] as [string, number])
      .sort(([a], [b]) => a.localeCompare(b))

    // Group by normalized key; keep the shortest (most general) canonical form per group
    // and sum the active counts of all members.
    const byNormalized = new Map<string, { canonical: string; count: number }>()
    for (const [name, count] of filteredWithCounts) {
      const key = normalize(name).toLowerCase()
      const canonical = normalize(name)
      const existing = byNormalized.get(key)
      if (!existing) {
        byNormalized.set(key, { canonical, count })
      } else {
        // Prefer the shorter canonical; always sum the counts.
        byNormalized.set(key, {
          canonical: canonical.length < existing.canonical.length ? canonical : existing.canonical,
          count: existing.count + count,
        })
      }
    }

    // Drop any name that has a shorter sibling that is a strict word-boundary prefix of it.
    // e.g. if "Addison" is in the list, drop "Addison Estates", "Addison Pointe", etc.
    const sortedEntries = [...byNormalized.values()].sort((a, b) => a.canonical.localeCompare(b.canonical))
    const dedupedEntries = sortedEntries.filter((entry) =>
      !sortedEntries.some((other) => other !== entry && entry.canonical.startsWith(other.canonical + ' '))
    )

    return dedupedEntries.map((entry, idx) => ({
      id: idx + 1,
      name: toTitle(entry.canonical),
      city: cityFilter ?? '',
      county: '',
      activeCount: entry.count,
    }))
  }

  async getNeighborhoodsByIds(ids: number[], cityFilter?: string): Promise<NeighborhoodLocation[]> {
    const set = new Set(ids)
    return (await this.getNeighborhoods(cityFilter)).filter((n) => set.has(n.id))
  }
}

export default RepliersLocationsService
