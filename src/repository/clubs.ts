import mongoose from 'mongoose'
import { ClubModel } from '../models/Club.js'
import { AreaModel } from '../models/Area.js'
import { MlsSubdivisionGroupModel } from '../models/MlsSubdivisionGroup.js'
import { pickMatchingClub } from '../lib/clubMatch.js'
import { FEATURED_ON_PARENT_QUERY, hasRichContent } from '../lib/hasRichContent.js'
import type { Club, ClubFilters, CreateClubInput, UpdateClubInput } from '../types/club.js'

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}

function toObjectId(id: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(id)
}

export class ClubsRepository {
  async createClub(input: CreateClubInput): Promise<Club> {
    const slug = input.slug || slugify(input.name)
    const doc = await ClubModel.create({
      areaId: toObjectId(input.areaId),
      name: input.name,
      slug,
      description: input.description,
      imageUrl: input.imageUrl,
      guideContent: input.guideContent,
      guideTitle: input.guideTitle,
      amenities: input.amenities || [],
      boundary: input.boundary,
      excludeBoundary: input.excludeBoundary,
      repliersFilters: input.repliersFilters || {},
      featured: input.featured ?? false,
      orderIndex: input.orderIndex ?? 0,
      status: input.status || 'draft',
      membershipRequired: input.membershipRequired,
      membershipType: input.membershipType,
      tier: input.tier,
      duesRange: input.duesRange,
      metaTitle: input.metaTitle,
      metaDescription: input.metaDescription,
      heroMedia: input.heroMedia ?? undefined,
      aiSummary: input.aiSummary ?? undefined,
      keyFacts: input.keyFacts ?? undefined,
      highlights: input.highlights ?? [],
      videos: input.videos ?? [],
      gallery: input.gallery ?? [],
      feeRows: input.feeRows ?? [],
      feesVerifiedOn: input.feesVerifiedOn ?? undefined,
      feesSource: input.feesSource ?? undefined,
      amenityDetails: input.amenityDetails ?? [],
      nearbyPlaces: input.nearbyPlaces ?? [],
      schools: input.schools ?? [],
      faqs: input.faqs ?? [],
      prosCons: input.prosCons ?? undefined,
      bestFor: input.bestFor ?? undefined,
      gateAddress: input.gateAddress ?? undefined,
      gateCoords: input.gateCoords ?? undefined,
      lastReviewedAt: input.lastReviewedAt ?? undefined,
      sourcesNote: input.sourcesNote ?? undefined,
      documents: input.documents ?? [],
      subPages: input.subPages ?? [],
    })
    return this.format(doc.toObject() as unknown as Record<string, unknown>)
  }

  async updateClub(id: string, input: UpdateClubInput): Promise<Club | null> {
    const update: Record<string, unknown> = {}
    if (input.areaId !== undefined) update.areaId = toObjectId(input.areaId)
    if (input.name !== undefined) update.name = input.name
    if (input.slug !== undefined) update.slug = input.slug
    if (input.description !== undefined) update.description = input.description
    if (input.imageUrl !== undefined) update.imageUrl = input.imageUrl
    if (input.guideContent !== undefined) update.guideContent = input.guideContent
    if (input.guideTitle !== undefined) update.guideTitle = input.guideTitle
    if (input.amenities !== undefined) update.amenities = input.amenities
    if (input.boundary !== undefined) update.boundary = input.boundary
    if (input.excludeBoundary !== undefined) update.excludeBoundary = input.excludeBoundary
    if (input.repliersFilters !== undefined) update.repliersFilters = input.repliersFilters
    if (input.featured !== undefined) update.featured = input.featured
    if (input.orderIndex !== undefined) update.orderIndex = input.orderIndex
    if (input.status !== undefined) update.status = input.status
    if (input.membershipRequired !== undefined) update.membershipRequired = input.membershipRequired
    if (input.membershipType !== undefined) update.membershipType = input.membershipType
    if (input.tier !== undefined) update.tier = input.tier
    if (input.duesRange !== undefined) update.duesRange = input.duesRange
    if (input.metaTitle !== undefined) update.metaTitle = input.metaTitle
    if (input.metaDescription !== undefined) update.metaDescription = input.metaDescription
    if (input.heroMedia !== undefined) update.heroMedia = input.heroMedia
    if (input.aiSummary !== undefined) update.aiSummary = input.aiSummary
    if (input.keyFacts !== undefined) update.keyFacts = input.keyFacts
    if (input.highlights !== undefined) update.highlights = input.highlights
    if (input.videos !== undefined) update.videos = input.videos
    if (input.gallery !== undefined) update.gallery = input.gallery
    if (input.feeRows !== undefined) update.feeRows = input.feeRows
    if (input.feesVerifiedOn !== undefined) update.feesVerifiedOn = input.feesVerifiedOn
    if (input.feesSource !== undefined) update.feesSource = input.feesSource
    if (input.amenityDetails !== undefined) update.amenityDetails = input.amenityDetails
    if (input.nearbyPlaces !== undefined) update.nearbyPlaces = input.nearbyPlaces
    if (input.schools !== undefined) update.schools = input.schools
    if (input.faqs !== undefined) update.faqs = input.faqs
    if (input.prosCons !== undefined) update.prosCons = input.prosCons
    if (input.bestFor !== undefined) update.bestFor = input.bestFor
    if (input.gateAddress !== undefined) update.gateAddress = input.gateAddress
    if (input.gateCoords !== undefined) update.gateCoords = input.gateCoords
    if (input.lastReviewedAt !== undefined) update.lastReviewedAt = input.lastReviewedAt
    if (input.sourcesNote !== undefined) update.sourcesNote = input.sourcesNote
    if (input.documents !== undefined) update.documents = input.documents
    if (input.subPages !== undefined) update.subPages = input.subPages

    const doc = await ClubModel.findByIdAndUpdate(
      toObjectId(id),
      { $set: update },
      { returnDocument: 'after' },
    )
    return doc ? this.format(doc.toObject() as unknown as Record<string, unknown>) : null
  }

  async deleteClub(id: string): Promise<boolean> {
    const result = await ClubModel.deleteOne({ _id: toObjectId(id) })
    return result.deletedCount > 0
  }

  /**
   * Delete every club that belongs to a city. Called when a city is deleted so
   * no club is left pointing at a missing parent.
   */
  async deleteClubsByCityId(cityId: string): Promise<void> {
    await ClubModel.deleteMany({ areaId: toObjectId(cityId) })
  }

  /** @deprecated Legacy name — use `deleteClubsByCityId`. */
  async deleteClubsByAreaId(areaId: string): Promise<void> {
    await this.deleteClubsByCityId(areaId)
  }

  async getClubById(id: string): Promise<Club | null> {
    if (!mongoose.isValidObjectId(id)) return null
    const doc = await ClubModel.findById(toObjectId(id))
    return doc
      ? await this.withCitySlug(this.format(doc.toObject() as unknown as Record<string, unknown>))
      : null
  }

  /**
   * Resolve a club by slug. When `citySlug` is supplied the club must also
   * belong to that city — this is what makes /{city}/{club} unambiguous.
   */
  async getClubBySlug(slug: string, citySlug?: string): Promise<Club | null> {
    const doc = await ClubModel.findOne({ slug: slug.toLowerCase() })
    if (!doc) return null
    let club = this.format(doc.toObject() as unknown as Record<string, unknown>)
    const citySlugValue = await this.resolveCitySlug(club.areaId)
    if (citySlug && citySlugValue && citySlugValue !== citySlug.toLowerCase()) return null
    club = { ...club, citySlug: citySlugValue }
    return club
  }

  /** Resolve the city slug for a club using its parent `areaId`. */
  private async resolveCitySlug(areaId: string): Promise<string | null> {
    if (!mongoose.isValidObjectId(areaId)) return null
    const city = await AreaModel.findById(areaId).select('slug').lean()
    return (city?.slug as string) ?? null
  }

  private async withCitySlug(club: Club): Promise<Club> {
    return { ...club, citySlug: await this.resolveCitySlug(club.areaId) }
  }

  /**
   * Attach the parent city slug to a batch of clubs using one query.
   * Every list response carries `citySlug` so callers can build the nested
   * /{city}/{club} URL without a per-row lookup.
   */
  private async attachCitySlugs(clubs: Club[]): Promise<Club[]> {
    const ids = [...new Set(clubs.map((c) => c.areaId))].filter((id) =>
      mongoose.isValidObjectId(id),
    )
    if (!ids.length) return clubs

    const cities = await AreaModel.find({ _id: { $in: ids } }, { slug: 1 }).lean()
    const slugById = new Map(cities.map((c) => [String(c._id), String(c.slug)]))
    return clubs.map((club) => ({
      ...club,
      citySlug: slugById.get(club.areaId) ?? null,
    }))
  }

  async getClubs(filters: ClubFilters = {}): Promise<{ clubs: Club[]; total: number }> {
    const limit = filters.limit ?? 100
    const offset = filters.offset ?? 0

    const baseQuery: Record<string, unknown> = {}
    if (filters.areaId) baseQuery.areaId = toObjectId(filters.areaId)
    if (filters.status) baseQuery.status = filters.status
    if (filters.featured !== undefined) baseQuery.featured = filters.featured

    const runQuery = async (query: Record<string, unknown>) => {
      const [docs, total] = await Promise.all([
        ClubModel.find(query).sort({ orderIndex: 1, createdAt: -1 }).skip(offset).limit(limit),
        ClubModel.countDocuments(query),
      ])
      const clubs = docs.map((d) =>
        this.format(d.toObject() as unknown as Record<string, unknown>),
      )
      return {
        // Resolve parent city slugs in one query so every list consumer can
        // build the nested /{city}/{club} URL without an extra lookup.
        clubs: await this.attachSubdivisionRaws(await this.attachCitySlugs(clubs)),
        total,
      }
    }

    if (!filters.withContentOnly) return runQuery(baseQuery)

    const gated = await runQuery({ ...baseQuery, ...FEATURED_ON_PARENT_QUERY })
    // Never gate the parent page empty: a city with no authored club content
    // still lists its published clubs rather than showing nothing.
    return gated.total > 0 ? gated : runQuery(baseQuery)
  }

  /**
   * Find the best-matching published club for a given property location.
   * A match is the boundary containing the point, or an exact neighborhood /
   * subdivision-group raw. See `pickMatchingClub`.
   */
  async getMatchingClub(opts: {
    neighborhood?: string
    city?: string
    lat?: number
    lng?: number
  }): Promise<Club | null> {
    const docs = await ClubModel.find({ status: 'published' }).sort({ orderIndex: 1, tier: 1 })
    const clubs = await this.attachSubdivisionRaws(
      docs.map((d) => this.format(d.toObject() as unknown as Record<string, unknown>)),
    )
    return pickMatchingClub(clubs, opts)
  }

  /** Exact MLS spellings from admin subdivision groups, keyed by club. */
  private async attachSubdivisionRaws(clubs: Club[]): Promise<Club[]> {
    if (!clubs.length) return clubs
    const ids = clubs
      .map((club) => club.id)
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id))
    if (!ids.length) return clubs

    const groups = await MlsSubdivisionGroupModel.find(
      { clubId: { $in: ids }, hidden: { $ne: true } },
      { clubId: 1, raw: 1 },
    ).lean()

    const byClub = new Map<string, string[]>()
    for (const group of groups) {
      const id = String(group.clubId)
      const list = byClub.get(id) ?? []
      for (const raw of group.raw ?? []) {
        const value = raw?.trim()
        if (value && !list.includes(value)) list.push(value)
      }
      byClub.set(id, list)
    }

    return clubs.map((club) => ({
      ...club,
      subdivisionRaws: byClub.get(club.id) ?? [],
    }))
  }

  private format(doc: Record<string, unknown>): Club {
    const id = (doc._id ?? doc.id) as { toString(): string }
    const filters = (doc.repliersFilters ?? {}) as Record<string, unknown>
    const areaId = String(doc.areaId)
    const club: Club = {
      id: id.toString(),
      orgId: doc.orgId ? String(doc.orgId) : undefined,
      areaId,
      cityId: areaId,
      description: (doc.description as string) ?? null,
      name: doc.name as string,
      slug: doc.slug as string,
      imageUrl: (doc.imageUrl as string) ?? null,
      guideContent: (doc.guideContent as string) ?? null,
      guideTitle: (doc.guideTitle as string) ?? null,
      amenities: (doc.amenities as string[]) ?? [],
      boundary: (doc.boundary as [number, number][][]) ?? null,
      excludeBoundary: (doc.excludeBoundary as [number, number][][]) ?? null,
      repliersFilters: {
        city: (filters.city as string[]) ?? undefined,
        area: (filters.area as string[]) ?? undefined,
        neighborhood: (filters.neighborhood as string[]) ?? undefined,
        zip: (filters.zip as string[]) ?? undefined,
        map: (filters.map as [number, number][][]) ?? undefined,
        minPrice: (filters.minPrice as number) ?? undefined,
        maxPrice: (filters.maxPrice as number) ?? undefined,
        minBeds: (filters.minBeds as number) ?? undefined,
        maxBeds: (filters.maxBeds as number) ?? undefined,
        minBaths: (filters.minBaths as number) ?? undefined,
        maxBaths: (filters.maxBaths as number) ?? undefined,
        class: (filters.class as string[]) ?? undefined,
        propertyType: (filters.propertyType as string[]) ?? undefined,
        status: (filters.status as string[]) ?? undefined,
        sortBy: (filters.sortBy as string) ?? undefined,
      },
      featured: (doc.featured as boolean) ?? false,
      orderIndex: (doc.orderIndex as number) ?? 0,
      status: doc.status as 'draft' | 'published',
      membershipRequired: (doc.membershipRequired as Club['membershipRequired']) ?? undefined,
      membershipType: (doc.membershipType as Club['membershipType']) ?? undefined,
      tier: (doc.tier as Club['tier']) ?? null,
      duesRange: (doc.duesRange as string) ?? undefined,
      metaTitle: (doc.metaTitle as string) ?? null,
      metaDescription: (doc.metaDescription as string) ?? null,
      heroMedia: (doc.heroMedia as Club['heroMedia']) ?? null,
      aiSummary: (doc.aiSummary as string) ?? null,
      keyFacts: (doc.keyFacts as Club['keyFacts']) ?? null,
      highlights: (doc.highlights as Club['highlights']) ?? [],
      videos: (doc.videos as Club['videos']) ?? [],
      gallery: (doc.gallery as Club['gallery']) ?? [],
      feeRows: (doc.feeRows as Club['feeRows']) ?? [],
      feesVerifiedOn: (doc.feesVerifiedOn as string) ?? null,
      feesSource: (doc.feesSource as string) ?? null,
      amenityDetails: (doc.amenityDetails as Club['amenityDetails']) ?? [],
      nearbyPlaces: (doc.nearbyPlaces as Club['nearbyPlaces']) ?? [],
      schools: (doc.schools as Club['schools']) ?? [],
      faqs: (doc.faqs as Club['faqs']) ?? [],
      prosCons: (doc.prosCons as Club['prosCons']) ?? null,
      bestFor: (doc.bestFor as string) ?? null,
      gateAddress: (doc.gateAddress as string) ?? null,
      gateCoords: (doc.gateCoords as Club['gateCoords']) ?? null,
      lastReviewedAt: (doc.lastReviewedAt as string) ?? null,
      sourcesNote: (doc.sourcesNote as string) ?? null,
      documents: (doc.documents as Club['documents']) ?? [],
      subPages: (doc.subPages as Club['subPages']) ?? [],
      createdAt: new Date(doc.createdAt as Date),
      updatedAt: new Date(doc.updatedAt as Date),
    }
    club.hasContent = hasRichContent(club)
    return club
  }
}
