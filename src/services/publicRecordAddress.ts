import addresser from 'addresser'

/** Counties FHF serves, as Repliers public records spell `address.area`. */
export const PUBLIC_RECORD_AREAS = [
  'Broward',
  'Palm Beach',
  'Miami-Dade',
  'Martin',
  'St. Lucie',
]

/** One row of Repliers /locations/autocomplete (source=PublicRecord). */
export type PublicRecordSuggestion = {
  locationId?: string
  name?: string
  address?: {
    city?: string
    state?: string
    zip?: string
    streetAddress?: string
    unitNumber?: string
  } | null
  map?: { latitude?: string | number; longitude?: string | number } | null
}

const DIRECTIONS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'])

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())

/**
 * Map a county-record suggestion to the same shape the Mapbox / Google
 * address suggestions use, plus the record's locationId and map point.
 */
export function toAddressSuggestion(row: PublicRecordSuggestion) {
  const street = (row.address?.streetAddress || row.name || '').trim()
  // County rolls spell it "Port Saint Lucie"; the MLS uses "Port St Lucie".
  const city = titleCase((row.address?.city || '').trim()).replace(
    /^Port Saint Lucie$/,
    'Port St Lucie'
  )
  if (/^Unincorporated/i.test(city)) return null
  const zip = (row.address?.zip || '').trim()
  const region = (row.address?.state || 'FL').trim()
  if (!street || !city) return null

  let parsed: ReturnType<typeof addresser.parseAddress>
  try {
    parsed = addresser.parseAddress(`${street}, ${city}, ${region} ${zip}`.trim())
  } catch {
    return null
  }
  if (!parsed.streetNumber || !parsed.streetName) return null

  // This addresser keeps a leading "NW" in streetName; split it out.
  const nameParts = parsed.streetName.split(/\s+/)
  const direction = DIRECTIONS.has(nameParts[0]!.toUpperCase())
    ? nameParts.shift()!.toUpperCase()
    : ''
  const streetName = nameParts.join(' ')
  if (!streetName) return null

  const line2 = (parsed as { addressLine2?: string }).addressLine2
  const unitFromLine = line2?.replace(/^(apt|unit|ste|#)\s*/i, '').trim()
  const unitNumber = (row.address?.unitNumber || unitFromLine || '').trim()
  const address = [parsed.streetNumber, direction, titleCase(streetName), parsed.streetSuffix]
    .filter(Boolean)
    .join(' ')
  const lat = Number(row.map?.latitude)
  const long = Number(row.map?.longitude)

  return {
    country: 'US',
    region,
    zip,
    city,
    streetNumber: parsed.streetNumber,
    streetName,
    streetSuffix: (parsed.streetSuffix || '').toUpperCase(),
    streetSuffixFull: parsed.streetSuffix,
    streetDirection: direction,
    ...(unitNumber ? { unitNumber } : {}),
    fullAddress: [address + (unitNumber ? ` #${unitNumber}` : ''), city, `${region} ${zip}`.trim()]
      .filter(Boolean)
      .join(', '),
    address,
    publicRecordId: row.locationId,
    ...(Number.isFinite(lat) && Number.isFinite(long) ? { lat, long } : {}),
  }
}
