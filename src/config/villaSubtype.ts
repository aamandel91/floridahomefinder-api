/**
 * Villas vs single family (Andy, 2026-12-17).
 *
 * Repliers' `details.style` says "Single Family Residence" for 1,336 listings
 * whose MLS PropertySubType is Villa (only 412 villas carry style "Villa").
 * Every style-"Villa" listing is also subtype Villa, and every other style
 * matches its subtype, so the MLS subtype settles it:
 *
 * - Single family = MLS subtype SingleFamilyResidence only (no villas).
 * - Villa = every MLS subtype Villa, whatever its style says.
 * - Listings show the MLS label: style "Single Family Residence" + subtype
 *   Villa reads as "Villa" on cards, the listing page and the index.
 */

const SFR_STYLE = 'Single Family Residence'
const VILLA_STYLE = 'Villa'
const SUBTYPE_KEY = 'raw.PropertySubType'

function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  return value != null && value !== '' ? [String(value)] : []
}

/**
 * Rewrite a search's home-type styles so single family leaves villas out and
 * Villa takes in the villas filed as single family. Leaves a search alone
 * when it already names positive MLS subtypes (the agent widget does).
 */
export function applyVillaSubtypeFilter(params: Record<string, unknown>): void {
  const styles = asList(params['style'])
  const positive = styles.filter((s) => !s.startsWith('not:')).map((s) => s.toLowerCase())
  const hasSfr = positive.includes(SFR_STYLE.toLowerCase())
  const hasVilla = positive.includes(VILLA_STYLE.toLowerCase())
  if (hasSfr === hasVilla) return

  const subtypes = asList(params[SUBTYPE_KEY])
  if (subtypes.some((s) => !s.startsWith('not:'))) return

  const exclude = hasSfr ? 'not:Villa' : 'not:SingleFamilyResidence'
  if (!hasSfr) params['style'] = [...styles, SFR_STYLE]
  if (!subtypes.includes(exclude)) params[SUBTYPE_KEY] = [...subtypes, exclude]
}

function subtypeOf(listing: Record<string, any>): string {
  return String(
    listing.raw?.PropertySubType ?? listing.mlsExtras?.PropertySubType ?? ''
  )
}

/** Show an MLS villa as "Villa" even when Repliers' style says single family. */
export function applyVillaStyle<T>(listing: T): T {
  const l = listing as unknown as Record<string, any>
  if (l?.details?.style === SFR_STYLE && subtypeOf(l) === 'Villa') {
    l.details.style = VILLA_STYLE
  }
  return listing
}
