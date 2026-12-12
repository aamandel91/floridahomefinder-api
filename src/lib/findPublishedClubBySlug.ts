import { ClubModel } from '../models/Club.js'

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

type PublishedClubLean = {
  name: string
  slug: string
  status: string
  boundary?: unknown
  excludeBoundary?: unknown
  repliersFilters?: { neighborhood?: string[]; map?: unknown } | null
  orderIndex?: number
}

/**
 * Resolve a published club for public routes and stats.
 *
 * Handles duplicate marketing slugs (e.g. `mirasol` vs `mirasol-country-club`)
 * by preferring an exact published match, then a single published slug that
 * extends the requested slug, then a unique name-prefix match among published clubs.
 */
export async function findPublishedClubBySlug(
  rawSlug: string,
): Promise<PublishedClubLean | null> {
  const slug = String(rawSlug || '')
    .trim()
    .toLowerCase()
  if (!slug) return null

  const exact = await ClubModel.findOne({ slug, status: 'published' })
    .select('name slug status boundary excludeBoundary repliersFilters orderIndex')
    .lean()
  if (exact) return exact as PublishedClubLean

  const prefix = new RegExp(`^${escapeRegex(slug)}(?:$|-)`)
  const bySlugPrefix = await ClubModel.find({ status: 'published', slug: prefix })
    .select('name slug status boundary excludeBoundary repliersFilters orderIndex')
    .sort({ orderIndex: 1, slug: 1 })
    .lean()

  if (bySlugPrefix.length === 1) {
    return bySlugPrefix[0] as PublishedClubLean
  }
  if (bySlugPrefix.length > 1) {
    const sorted = [...bySlugPrefix].sort((a, b) => {
      const orderA = a.orderIndex ?? 0
      const orderB = b.orderIndex ?? 0
      if (orderA !== orderB) return orderA - orderB
      return String(b.slug).length - String(a.slug).length
    })
    return sorted[0] as PublishedClubLean
  }

  const namePrefix = new RegExp(`^${escapeRegex(slug.replace(/-/g, ' '))}\\b`, 'i')
  const byName = await ClubModel.find({
    status: 'published',
    name: namePrefix,
  })
    .select('name slug status boundary excludeBoundary repliersFilters orderIndex')
    .sort({ orderIndex: 1, slug: 1 })
    .lean()

  if (byName.length === 1) return byName[0] as PublishedClubLean
  if (byName.length > 1) {
    const exactName = byName.find(
      (club) => club.name.trim().toLowerCase() === slug.replace(/-/g, ' '),
    )
    if (exactName) return exactName as PublishedClubLean
    return byName[0] as PublishedClubLean
  }

  return null
}
