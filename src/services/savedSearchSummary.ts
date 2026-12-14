/**
 * Plain-English summary of a saved search's criteria, for the top of every
 * alert email ("3+ bed single family homes in Boca Raton from $600,000 to
 * $900,000, waterfront").
 */

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean)
  if (typeof value === 'string' && value.trim()) return [value.trim()]
  return []
}

function num(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`
}

/** "A, B and C" */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function homeNoun(filters: Record<string, unknown>): string {
  const styles = list(filters['style']).map((s) => s.toLowerCase())
  const listingType = String(filters['listingType'] || '')
  if (styles.length === 1) {
    const s = styles[0]
    if (s.includes('condo')) return 'condos'
    if (s.includes('town')) return 'townhomes'
    if (s.includes('villa')) return 'villas'
    if (s.includes('single')) return 'single family homes'
    return `${s} homes`
  }
  if (listingType === 'condo') return 'condos'
  if (listingType === 'land') return 'lots and land'
  if (listingType === 'commercial') return 'commercial properties'
  return 'homes'
}

type NamedArea = { type: 'include' | 'exclude'; name?: string }

const areaNames = (areas: NamedArea[], type: NamedArea['type']) =>
  areas
    .filter((a) => a.type === type && typeof a.name === 'string' && a.name.trim())
    .map((a) => a.name!.trim())

export function describeCriteria(
  filters: Record<string, unknown>,
  areas: NamedArea[] = [],
): string {
  const parts: string[] = []
  const minBeds = num(filters['minBeds'])
  const minBaths = num(filters['minBaths'])
  const sizeBits: string[] = []
  if (minBeds) sizeBits.push(`${minBeds}+ bed`)
  if (minBaths) sizeBits.push(`${minBaths}+ bath`)
  const noun = homeNoun(filters)
  const rent = String(filters['listingStatus'] || '') === 'rent'
  parts.push([sizeBits.join(', '), noun, rent ? 'for rent' : ''].filter(Boolean).join(' '))

  const places = [
    ...list(filters['neighborhood']),
    ...list(filters['city']),
    ...list(filters['area']),
  ]
  const named = areaNames(areas, 'include')
  if (named.length) places.push(...named)
  if (places.length) {
    const shown = places.slice(0, 4)
    const more = places.length - shown.length
    parts.push(`in ${joinAnd(more > 0 ? [...shown, `${more} more`] : shown)}`)
  } else if (Array.isArray(filters['polygons']) || filters['mapBounds'] || areas.length) {
    parts.push('in your map area')
  }
  const notIn = areaNames(areas, 'exclude')
  if (notIn.length) parts.push(`(not ${joinAnd(notIn)})`)

  const minPrice = num(filters['minPrice'])
  const maxPrice = num(filters['maxPrice'])
  if (minPrice && maxPrice) parts.push(`from ${money(minPrice)} to ${money(maxPrice)}`)
  else if (maxPrice) parts.push(`up to ${money(maxPrice)}`)
  else if (minPrice) parts.push(`from ${money(minPrice)}`)

  let text = parts.join(' ')
  const extras: string[] = []
  if (filters['waterfront'] === 'Y') extras.push('waterfront')
  const amenities = list(filters['amenities'])
  if (amenities.length) extras.push(...amenities.slice(0, 3).map((a) => a.toLowerCase()))
  const minSqft = num(filters['minSqft'])
  if (minSqft) extras.push(`${minSqft.toLocaleString('en-US')}+ sq ft`)
  if (extras.length) text += `, ${joinAnd(extras)}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}
