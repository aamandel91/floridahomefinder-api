/**
 * PDP (property detail page) link builders — backend port of
 * frontend/src/utils/propertyUrls.ts + streetAddressParts.ts.
 *
 * Keep in sync with the frontend: slugs generated here must match the
 * canonical /homes/… URLs the Next.js PDP resolves, otherwise the links
 * Claude hands out 404.
 *
 * Canonical format:  /homes/{street}-{city}-{state2}-{zip5}
 *   street = number + directionPrefix + name + suffix + unit (unit last)
 * Legacy format:     /listing/{street}-{city}-{state}-{zip}-{mlsNumber}
 * Direct format:     /listing/{mlsNumber}
 */

// ── Port of streetAddressParts.ts ────────────────────────────────────────────

const SUFFIX_CANON: Record<string, string> = {
  avenue: 'ave', ave: 'ave', street: 'st', st: 'st', road: 'rd', rd: 'rd',
  drive: 'dr', dr: 'dr', boulevard: 'blvd', blvd: 'blvd', lane: 'ln', ln: 'ln',
  court: 'ct', ct: 'ct', circle: 'cir', cir: 'cir', terrace: 'ter', ter: 'ter',
  trail: 'trl', trl: 'trl', highway: 'hwy', hwy: 'hwy', parkway: 'pkwy',
  pkwy: 'pkwy', place: 'pl', pl: 'pl', way: 'way', run: 'run', loop: 'loop',
  path: 'path', pass: 'pass', pike: 'pike', row: 'row', walk: 'walk',
}
const DIR_CANON: Record<string, string> = {
  n: 'n', north: 'n', s: 's', south: 's', e: 'e', east: 'e', w: 'w', west: 'w',
  ne: 'ne', northeast: 'ne', nw: 'nw', northwest: 'nw',
  se: 'se', southeast: 'se', sw: 'sw', southwest: 'sw',
}
const token = (v?: string) => (v || '').toLowerCase().replace(/[^a-z0-9]/g, '')

export interface StreetAddressParts {
  streetName?: string
  streetSuffix?: string
  streetDirection?: string
  streetDirectionPrefix?: string
  unitNumber?: string
}

export function dedupeStreetParts<T extends StreetAddressParts>(parts: T): T {
  const out = { ...parts }
  let tokens = (out.streetName || '').trim().split(/\s+/).filter(Boolean)

  while (
    tokens.length >= 2 &&
    SUFFIX_CANON[token(tokens[tokens.length - 1])] &&
    token(tokens[tokens.length - 1]) === token(tokens[tokens.length - 2])
  ) {
    tokens = tokens.slice(0, -1)
  }
  if (tokens.length) out.streetName = tokens.join(' ')

  const first = token(tokens[0])
  const last = token(tokens[tokens.length - 1])

  if (
    out.streetSuffix &&
    SUFFIX_CANON[last] &&
    SUFFIX_CANON[last] === SUFFIX_CANON[token(out.streetSuffix)]
  ) {
    out.streetSuffix = undefined
  }

  const inName = (dir?: string) => {
    const c = DIR_CANON[token(dir)]
    return Boolean(c && (DIR_CANON[first] === c || DIR_CANON[last] === c))
  }
  if (inName(out.streetDirectionPrefix)) out.streetDirectionPrefix = undefined
  if (inName(out.streetDirection)) out.streetDirection = undefined

  if (out.unitNumber) {
    const raw = out.unitNumber.replace(/^(?:#|apt|apartment|unit)\s*/i, '').trim()
    const unitParts = raw.split(/[\s#]+/).filter(Boolean)
    const firstUnit = token(unitParts[0])
    const suffixCanon = SUFFIX_CANON[token(out.streetSuffix)] || SUFFIX_CANON[last]
    if (firstUnit && SUFFIX_CANON[firstUnit] && SUFFIX_CANON[firstUnit] === suffixCanon) {
      if (unitParts.length <= 1) {
        out.unitNumber = undefined
      } else {
        out.unitNumber = unitParts.slice(1).join(' ')
      }
    }
  }

  return out
}

// ── Port of propertyUrls.ts builders ─────────────────────────────────────────

export interface PdpAddressInput extends StreetAddressParts {
  streetNumber?: string
  city?: string
  state?: string
  zip?: string
  /** One-line street fallback ("1500 SW 15th Street") when components missing. */
  street?: string
}

export function normalizeUnitNumber(unitNumber?: string): string {
  return (unitNumber || '')
    .trim()
    .replace(/^(?:#|apt|apartment|unit)\s*/i, '')
    .trim()
}

function slugifyParts(parts: Array<string | undefined>): string {
  return parts
    .filter(Boolean)
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Canonical permanent URL — /homes/{address-slug} (no MLS number). */
export function generateStaticPropertyUrl(address: PdpAddressInput): string {
  const deduped = dedupeStreetParts(address)
  const direction = deduped.streetDirectionPrefix || deduped.streetDirection || ''
  const unitNumber = normalizeUnitNumber(deduped.unitNumber)
  const street = [
    address.streetNumber,
    direction || undefined,
    deduped.streetName,
    deduped.streetSuffix,
    unitNumber && unitNumber !== address.streetNumber ? unitNumber : undefined,
  ]
    .filter(Boolean)
    .join('-')
  const slug = slugifyParts([street, address.city, address.state, address.zip])
  return `/homes/${slug}`
}

/** Legacy URL — /listing/{address-slug}-{mlsNumber}. */
export function generateLegacyPropertyUrl(
  address: PdpAddressInput,
  mlsNumber: string | number,
): string {
  const slug = slugifyParts([
    address.street,
    address.city,
    address.state,
    address.zip,
    String(mlsNumber),
  ])
  return `/listing/${slug}`
}

/** Direct URL by MLS number — /listing/{mlsNumber}. */
export function generateDirectPropertyUrl(mlsNumber: string | number): string {
  return `/listing/${mlsNumber}`
}

/** Mirrors frontend generatePropertyUrl: components win, one-line street as fallback. */
export function generatePropertyUrl(address: PdpAddressInput): string {
  if (address.streetNumber || address.streetName) {
    return generateStaticPropertyUrl(address)
  }
  if (address.street) {
    const streetParts = address.street.trim().split(/\s+/)
    return generateStaticPropertyUrl({
      streetNumber: streetParts[0],
      unitNumber: address.unitNumber,
      streetName:
        streetParts.slice(1, -1).join(' ') || streetParts.slice(1).join(' '),
      streetSuffix:
        streetParts.length > 2 ? streetParts[streetParts.length - 1] : undefined,
      city: address.city,
      state: address.state,
      zip: address.zip,
    })
  }
  return '/homes'
}

// ── Links from a live Repliers listing ───────────────────────────────────────

export interface ListingLinks {
  canonical_path: string
  canonical_url: string
  legacy_path: string
  legacy_url: string
  direct_path: string
  direct_url: string
}

export function buildListingLinks(
  address: Record<string, unknown> | undefined,
  mlsNumber: string | undefined,
  siteUrl: string,
): ListingLinks {
  const a = (address ?? {}) as PdpAddressInput
  const canonicalPath = generatePropertyUrl(a)
  const legacyPath = mlsNumber
    ? generateLegacyPropertyUrl(
        {
          street:
            a.street ??
            ([a.streetNumber, a.streetDirectionPrefix ?? a.streetDirection, a.streetName, a.streetSuffix, a.unitNumber]
              .filter(Boolean)
              .join(' ') || undefined),
          city: a.city,
          state: a.state,
          zip: a.zip,
        },
        mlsNumber,
      )
    : '/listing'
  const directPath = mlsNumber ? generateDirectPropertyUrl(mlsNumber) : '/listing'
  return {
    canonical_path: canonicalPath,
    canonical_url: `${siteUrl}${canonicalPath}`,
    legacy_path: legacyPath,
    legacy_url: `${siteUrl}${legacyPath}`,
    direct_path: directPath,
    direct_url: `${siteUrl}${directPath}`,
  }
}

/**
 * Compact, token-friendly summary of a Repliers listing, with PDP links.
 * Defensive: Repliers detail fields vary by board, so everything is optional.
 */
export function summarizeListing(
  listing: Record<string, any>,
  siteUrl: string,
): Record<string, unknown> {
  const address = (listing.address ?? {}) as Record<string, any>
  const details = (listing.details ?? {}) as Record<string, any>
  const images = Array.isArray(listing.images) ? listing.images : []
  return {
    mlsNumber: listing.mlsNumber ?? null,
    boardId: listing.boardId ?? null,
    status: listing.status ?? null,
    lastStatus: listing.lastStatus ?? null,
    listPrice: listing.listPrice != null ? Number(listing.listPrice) : null,
    soldPrice: listing.soldPrice && Number(listing.soldPrice) > 0 ? Number(listing.soldPrice) : null,
    address: [address.streetNumber, address.streetDirectionPrefix ?? address.streetDirection, address.streetName, address.streetSuffix, address.unitNumber]
      .filter(Boolean)
      .join(' ') || null,
    city: address.city ?? null,
    state: address.state ?? null,
    zip: address.zip ?? null,
    neighborhood: address.neighborhood ?? null,
    beds: details.numBedrooms ?? details.bedrooms ?? null,
    baths: details.numBathrooms ?? null,
    sqft: details.sqft ? Number(String(details.sqft).replace(/,/g, '')) : null,
    style: details.style ?? listing.style ?? null,
    propertyType: listing.propertyType ?? details.propertyType ?? null,
    yearBuilt: details.yearBuilt ?? null,
    daysOnMarket: listing.daysOnMarket ?? null,
    listDate: listing.listDate ?? null,
    photoCount: listing.photoCount ?? images.length,
    photo: images[0] ?? null,
    links: buildListingLinks(address, listing.mlsNumber, siteUrl),
  }
}
