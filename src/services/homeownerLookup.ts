/**
 * "Homeowner (Public Record)" — Zillow-parity action tag.
 *
 * When a lead submits the home value estimate form, we look up the entered
 * address in the county property appraiser's public parcel data and apply the
 * tag ONLY when the owner name on record matches the lead's name exactly
 * (normalized: case/punctuation-insensitive LAST+FIRST token sequence).
 * No match, partial match, trust/LLC ownership, unsupported county, or any
 * lookup failure → no tag. No predictions, no guessing.
 *
 * Data sources (both public, no key, verified 2026-10-26):
 * - Palm Beach County PAO ArcGIS (county-hosted, live):
 *   gis.pbcgov.org/.../Parcels/PARCEL_INFO/FeatureServer/4
 *   Owner format: "ORELLANA JUAN J" (LAST FIRST M), co-owner in OWNER_NAME2.
 * - Broward County GIS hosted tax roll (official bcgisdata_BCGIS, roll cadence):
 *   services.arcgis.com/JMAJrTsHNLrSsWf5/.../QAlertBCPA_Parcel_TaxRoll/FeatureServer/3
 *   Owner format: "ALBOUCREK,MICHAEL J & STACIE L" (LAST,FIRST).
 *   NOTE: SITUS_CITY holds the state ('FL'); city is matched via SITUS_ZIP_CODE.
 */

import { trackLeadActivitySafe } from './leadActivity.js'

export const HOMEOWNER_TAG = 'Homeowner (Public Record)'

export type County = 'broward' | 'palm_beach'

const PBC_QUERY_URL =
  'https://gis.pbcgov.org/arcgis/rest/services/Parcels/PARCEL_INFO/FeatureServer/4/query'
const BROWARD_QUERY_URL =
  'https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/QAlertBCPA_Parcel_TaxRoll/FeatureServer/3/query'

/** Broward owns all 333xx plus this explicit set of 330xx zips
 *  (330xx is shared with Miami-Dade, so a bare prefix match is not safe). */
const BROWARD_330_ZIPS = new Set([
  '33004', '33009', '33019', '33020', '33021', '33023', '33024', '33025',
  '33026', '33027', '33028', '33029', '33060', '33061', '33062', '33063',
  '33064', '33065', '33066', '33067', '33068', '33069', '33071', '33073',
  '33075', '33076', '33077', '33097',
])

export function countyForZip(zip?: string): County | null {
  const zip5 = String(zip || '').replace(/[^0-9]/g, '').slice(0, 5)
  if (zip5.length !== 5) return null
  if (zip5.startsWith('333')) return 'broward'
  if (BROWARD_330_ZIPS.has(zip5)) return 'broward'
  if (zip5.startsWith('334')) return 'palm_beach'
  return null
}

/** USPS-style street suffix tokens stripped from the end of a user-entered
 *  street name so `STREET_NAME LIKE '<name>%'` matches the county's bare
 *  street-name field whether or not the form included the suffix. */
const STREET_SUFFIX_TOKENS = new Set([
  'ST', 'AVE', 'AV', 'BLVD', 'DR', 'RD', 'CT', 'LN', 'WAY', 'TER', 'CIR',
  'PL', 'PKWY', 'HWY', 'TRL', 'SQ', 'PLZ', 'PT', 'PATH', 'ROW', 'RUN',
  'LOOP', 'XING', 'BND', 'GLN', 'CV', 'MNR', 'EXT', 'ALY', 'N', 'S', 'E', 'W',
  'NE', 'NW', 'SE', 'SW',
])

export function normalizeStreetName(name?: string): string {
  const tokens = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  while (tokens.length > 1 && STREET_SUFFIX_TOKENS.has(tokens[tokens.length - 1])) {
    tokens.pop()
  }
  return tokens.join(' ')
}

function escapeSql(value: string): string {
  return value.replace(/'/g, "''")
}

export function buildWhere(
  county: County,
  streetNumber: string,
  streetName: string,
): string | null {
  const num = String(streetNumber || '').trim()
  const name = normalizeStreetName(streetName)
  if (!num || !name) return null
  if (county === 'palm_beach') {
    return `STREET_NUMBER='${escapeSql(num)}' AND STREET_NAME LIKE '${escapeSql(name)}%'`
  }
  return `SITUS_STREET_NUMBER='${escapeSql(num)}' AND SITUS_STREET_NAME LIKE '${escapeSql(name)}%'`
}

/** Entity/ownership tokens — a record containing any of these is a trust,
 *  company, or public body, never an exact person match → no tag. */
const ENTITY_TOKENS = new Set([
  'TRUST', 'TRUSTEE', 'TRS', 'TR', 'REVOCABLE', 'IRREVOCABLE', 'LIVING',
  'LLC', 'LLP', 'LP', 'LTD', 'INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY',
  'ASSOC', 'ASSOCIATES', 'PARTNERS', 'PARTNERSHIP', 'HOLDINGS', 'HOLDING',
  'PROPERTIES', 'PROPERTY', 'INVESTMENTS', 'INVESTMENT', 'VENTURES',
  'ENTERPRISES', 'GROUP', 'BANK', 'CHURCH', 'CITY', 'COUNTY', 'STATE',
  'GOVERNMENT', 'AUTHORITY', 'DISTRICT', 'ESTATE', 'FOUNDATION',
  'MINISTRIES', 'HOMES', 'BUILDERS', 'DEVELOPMENT', 'MANAGEMENT', 'REALTY',
  'ETAL', 'ET', 'AL', 'UX', 'VIR', 'DEPT', 'DEPARTMENT', 'DIST',
])

function tokenize(value: string): string[] {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * Normalized exact match: the owner record must contain the lead's
 * LAST...FIRST tokens as a contiguous sequence (trailing middle initials,
 * suffixes, and spouse names are allowed). Trusts/entities never match.
 * Nicknames ("Bill" vs "WILLIAM") do not match.
 */
export function ownerNameMatches(
  ownerName: string | null | undefined,
  firstName?: string,
  lastName?: string,
): boolean {
  const ownerTokens = tokenize(String(ownerName || ''))
  const first = tokenize(String(firstName || ''))[0]
  const lastTokens = tokenize(String(lastName || ''))
  if (!ownerTokens.length || !first || !lastTokens.length) return false
  if (ownerTokens.some((t) => ENTITY_TOKENS.has(t))) return false
  const seq = [...lastTokens, first]
  if (seq.length > ownerTokens.length) return false
  outer: for (let i = 0; i + seq.length <= ownerTokens.length; i++) {
    for (let j = 0; j < seq.length; j++) {
      if (ownerTokens[i + j] !== seq[j]) continue outer
    }
    return true
  }
  return false
}

export type HomeownerMatch = {
  county: County
  folio: string
  ownerName: string
}

export type FetchJson = (url: string) => Promise<any>

const defaultFetchJson: FetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`parcel lookup HTTP ${res.status}`)
  return res.json()
}

function buildUrl(county: County, where: string, outFields: string): string {
  const base = county === 'palm_beach' ? PBC_QUERY_URL : BROWARD_QUERY_URL
  const params = new URLSearchParams({
    where,
    outFields,
    returnGeometry: 'false',
    f: 'json',
    resultRecordCount: '25',
  })
  return `${base}?${params.toString()}`
}

/**
 * Resolve the entered address to the owner name on the county record.
 * Returns null on no match, unsupported county, multiple/no parcels, or
 * lookup failure is left to the caller (fetchJson throws).
 */
export async function lookupHomeowner(
  input: {
    firstName?: string
    lastName?: string
    streetNumber?: string
    streetName?: string
    zip?: string
  },
  fetchJson: FetchJson = defaultFetchJson,
): Promise<HomeownerMatch | null> {
  const county = countyForZip(input.zip)
  if (!county) return null
  const where = buildWhere(county, String(input.streetNumber || ''), input.streetName)
  if (!where) return null

  const zip5 = String(input.zip || '').replace(/[^0-9]/g, '').slice(0, 5)

  if (county === 'palm_beach') {
    const data = await fetchJson(buildUrl(county, where, 'PARID,OWNER_NAME1,OWNER_NAME2'))
    const features = Array.isArray(data?.features) ? data.features : []
    for (const f of features) {
      const a = f?.attributes || {}
      for (const candidate of [a.OWNER_NAME1, a.OWNER_NAME2]) {
        if (ownerNameMatches(candidate, input.firstName, input.lastName)) {
          return {
            county,
            folio: String(a.PARID || ''),
            ownerName: String(candidate).trim(),
          }
        }
      }
    }
    return null
  }

  // Broward: SITUS_ZIP_CODE is numeric and may carry a ZIP+4 (333011570),
  // so filter client-side on the 5-digit prefix.
  const data = await fetchJson(
    buildUrl(county, where, 'FOLIO,NAME_LINE_1,NAME_LINE_2,SITUS_ZIP_CODE'),
  )
  const features = Array.isArray(data?.features) ? data.features : []
  for (const f of features) {
    const a = f?.attributes || {}
    if (zip5 && !String(a.SITUS_ZIP_CODE || '').startsWith(zip5)) continue
    for (const candidate of [a.NAME_LINE_1, a.NAME_LINE_2]) {
      if (ownerNameMatches(candidate, input.firstName, input.lastName)) {
        return {
          county,
          folio: String(a.FOLIO || ''),
          ownerName: String(candidate).trim(),
        }
      }
    }
  }
  return null
}

const COUNTY_LABEL: Record<County, string> = {
  broward: 'Broward County',
  palm_beach: 'Palm Beach County',
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim()
}

/**
 * Post-estimate-form hook. Fire-and-forget — never blocks or fails the lead
 * submission. Tag delivery goes through trackLeadActivitySafe, so SureSend
 * failures land in the failed_leads retry queue. Lookup failures (county
 * endpoint down) only log — no data means no tag.
 */
export async function applyHomeownerTagIfMatched(lead: {
  email?: string
  firstName?: string
  lastName?: string
  name?: string
  propertyAddress?: string
  customFields?: Record<string, string | number | boolean>
}): Promise<void> {
  const email = str(lead.email)
  const cf = lead.customFields || {}
  let firstName = str(lead.firstName)
  let lastName = str(lead.lastName)
  if ((!firstName || !lastName) && lead.name) {
    const parts = str(lead.name).split(/\s+/)
    if (parts.length >= 2) {
      firstName = firstName || parts[0]
      lastName = lastName || parts[parts.length - 1]
    }
  }
  if (!email || !firstName || !lastName) return

  const streetNumber = str(cf.street_number)
  const streetName = str(cf.street_name)
  const zip = str(cf.zip)
  if (!streetNumber || !streetName || !zip) return

  let match: HomeownerMatch | null = null
  try {
    match = await lookupHomeowner({ firstName, lastName, streetNumber, streetName, zip })
  } catch (err) {
    console.error('[HomeownerLookup] parcel lookup failed:', err)
    return
  }
  if (!match) return

  await trackLeadActivitySafe({
    email,
    ruusterEvent: 'homeowner_verified',
    tags: [HOMEOWNER_TAG],
    note: {
      subject: `${HOMEOWNER_TAG} — ${COUNTY_LABEL[match.county]}`,
      body:
        `Owner on record matches lead name.\n` +
        `Parcel: ${match.folio}\n` +
        `Owner on record: ${match.ownerName}\n` +
        `Address checked: ${str(lead.propertyAddress) || `${streetNumber} ${streetName}, ${zip}`}`,
    },
    property: lead.propertyAddress ? { address: str(lead.propertyAddress) } : undefined,
    metadata: {
      county: match.county,
      folio: match.folio,
      ownerOnRecord: match.ownerName,
    },
  })
}
