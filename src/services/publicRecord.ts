/**
 * Admin / MCP Repliers PublicRecord helpers.
 * Owner names only when includeOwner=true (never for public site responses).
 */

import config from '../config.js'
import { repliersHeaders } from '../lib/repliersContext.js'

const REPLIERS_BASE = config.repliers.base_url || 'https://api.repliers.io'
const API_KEY = config.repliers.api_key || ''

const LOCATION_FIELDS =
  'locationId,name,type,subType,address,map,size,source'

const RECORD_FIELDS_NO_OWNER = [
  'publicRecord.apn',
  'publicRecord.yearBuiltActual',
  'publicRecord.totalBuildingSqft',
  'publicRecord.numberOfBedroom',
  'publicRecord.numberOfBaths',
].join(',')

const RECORD_FIELDS_OWNER = `${RECORD_FIELDS_NO_OWNER},publicRecord.ownerFullName`

export type PublicRecordLocation = {
  locationId: string
  name: string
  address?: Record<string, unknown> | null
  map?: { latitude?: unknown; longitude?: unknown } | null
  publicRecord?: Record<string, unknown> | null
}

async function fetchLocations(
  params: URLSearchParams,
): Promise<{ locations: PublicRecordLocation[]; numPages: number }> {
  if (!API_KEY) return { locations: [], numPages: 0 }
  const res = await fetch(`${REPLIERS_BASE}/locations?${params}`, {
    headers: {
      Accept: 'application/json',
      ...repliersHeaders(),
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    console.error('[publicRecord] upstream', res.status, body.slice(0, 300))
    return { locations: [], numPages: 0 }
  }
  const data = (await res.json()) as {
    locations?: Array<Record<string, unknown>>
    numPages?: number
  }
  const locations = (data.locations ?? [])
    .filter((loc) => loc?.locationId != null && loc.locationId !== '')
    .map((loc) => ({
      locationId: String(loc.locationId),
      name: typeof loc.name === 'string' ? loc.name : '',
      address: (loc.address as Record<string, unknown> | null) ?? null,
      map: (loc.map as PublicRecordLocation['map']) ?? null,
      publicRecord: (loc.publicRecord as Record<string, unknown> | null) ?? null,
    }))
  return { locations, numPages: data.numPages ?? 1 }
}

export async function lookupPublicRecordByPoint(
  lat: number,
  long: number,
  opts?: { includeOwner?: boolean },
): Promise<PublicRecordLocation[]> {
  const fields = `${LOCATION_FIELDS},${
    opts?.includeOwner ? RECORD_FIELDS_OWNER : RECORD_FIELDS_NO_OWNER
  }`
  const { locations } = await fetchLocations(
    new URLSearchParams({
      lat: String(lat),
      long: String(long),
      source: 'PublicRecord',
      type: 'property',
      pointWithinBoundary: 'true',
      fields,
      resultsPerPage: '300',
      pageNum: '1',
    }),
  )
  return locations
}

export async function countParcelsInMapPolygon(
  mapJson: string,
): Promise<{ parcelCount: number; pagesCapped: boolean }> {
  const resultsPerPage = 1000
  const maxPages = 12
  const base = {
    map: mapJson,
    type: 'property',
    source: 'PublicRecord',
    hasBoundary: 'true',
    resultsPerPage: String(resultsPerPage),
    fields: 'locationId,name',
  }
  const first = await fetchLocations(
    new URLSearchParams({ ...base, pageNum: '1' }),
  )
  const pages = Math.min(first.numPages || 1, maxPages)
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
      fetchLocations(new URLSearchParams({ ...base, pageNum: String(i + 2) })),
    ),
  )
  const byId = new Map<string, true>()
  for (const loc of [first, ...rest].flatMap((p) => p.locations)) {
    if (loc.locationId) byId.set(loc.locationId, true)
  }
  return {
    parcelCount: byId.size,
    pagesCapped: pages >= maxPages && first.numPages > maxPages,
  }
}

export function extractBuildingFacts(loc: PublicRecordLocation | null | undefined): {
  sqft: number | null
  yearBuilt: number | null
  ownerFullName: string | null
} {
  const pr = loc?.publicRecord
  if (!pr) return { sqft: null, yearBuilt: null, ownerFullName: null }
  const sqftRaw = Number(pr.totalBuildingSqft)
  const yearRaw = Number(pr.yearBuiltActual)
  const owner =
    typeof pr.ownerFullName === 'string' && pr.ownerFullName.trim()
      ? pr.ownerFullName.trim()
      : null
  return {
    sqft: Number.isFinite(sqftRaw) && sqftRaw > 0 ? Math.round(sqftRaw) : null,
    yearBuilt: Number.isFinite(yearRaw) && yearRaw > 0 ? Math.round(yearRaw) : null,
    ownerFullName: owner,
  }
}

/** MLS vs assessor mismatch — same bands as CMA similarity scoring. */
export function publicRecordSanityFlags(input: {
  mlsSqft?: number | null
  mlsYearBuilt?: number | null
  recordSqft?: number | null
  recordYearBuilt?: number | null
}): { sqftMismatch: boolean; yearMismatch: boolean; flags: string[] } {
  const flags: string[] = []
  let sqftMismatch = false
  let yearMismatch = false
  const mlsSqft = input.mlsSqft != null && input.mlsSqft > 0 ? input.mlsSqft : null
  const recordSqft =
    input.recordSqft != null && input.recordSqft > 0 ? input.recordSqft : null
  if (mlsSqft != null && recordSqft != null) {
    if (Math.abs(mlsSqft - recordSqft) / mlsSqft > 0.3) {
      sqftMismatch = true
      flags.push(`sqft MLS ${Math.round(mlsSqft)} vs record ${Math.round(recordSqft)}`)
    }
  }
  const mlsYear =
    input.mlsYearBuilt != null && input.mlsYearBuilt > 0 ? input.mlsYearBuilt : null
  const recordYear =
    input.recordYearBuilt != null && input.recordYearBuilt > 0
      ? input.recordYearBuilt
      : null
  if (mlsYear != null && recordYear != null && Math.abs(mlsYear - recordYear) > 10) {
    yearMismatch = true
    flags.push(`year built MLS ${mlsYear} vs record ${recordYear}`)
  }
  return { sqftMismatch, yearMismatch, flags }
}
