import mongoose from 'mongoose'
import { AreaModel } from '../models/Area.js'
import { FEATURED_ON_PARENT_QUERY, hasRichContent } from '../lib/hasRichContent.js'
import type {
  City,
  CityFilters,
  CreateCityInput,
  UpdateCityInput,
} from '../types/area.js'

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

/**
 * Repository for the admin-managed City (legacy "Area") documents.
 *
 * `AreasRepository` is kept as an alias so existing imports keep working —
 * both point at the same collection.
 */
export class CitiesRepository {
  async createCity(input: CreateCityInput): Promise<City> {
    const slug = input.slug || slugify(input.name)
    const doc = await AreaModel.create({
      name: input.name,
      slug,
      county: input.county,
      description: input.description,
      imageUrl: input.imageUrl,
      guideContent: input.guideContent,
      guideTitle: input.guideTitle,
      features: input.features || [],
      boundary: input.boundary,
      excludeBoundary: input.excludeBoundary,
      repliersFilters: input.repliersFilters || {},
      featured: input.featured ?? false,
      orderIndex: input.orderIndex ?? 0,
      status: input.status || 'draft',
      metaTitle: input.metaTitle,
      metaDescription: input.metaDescription,
    })
    return this.format(doc.toObject() as unknown as Record<string, unknown>)
  }

  async updateCity(id: string, input: UpdateCityInput): Promise<City | null> {
    const update: Record<string, unknown> = {}
    if (input.name !== undefined) update.name = input.name
    if (input.slug !== undefined) update.slug = input.slug
    if (input.county !== undefined) update.county = input.county
    if (input.description !== undefined) update.description = input.description
    if (input.imageUrl !== undefined) update.imageUrl = input.imageUrl
    if (input.guideContent !== undefined) update.guideContent = input.guideContent
    if (input.guideTitle !== undefined) update.guideTitle = input.guideTitle
    if (input.features !== undefined) update.features = input.features
    if (input.boundary !== undefined) update.boundary = input.boundary
    if (input.excludeBoundary !== undefined) update.excludeBoundary = input.excludeBoundary
    if (input.repliersFilters !== undefined) update.repliersFilters = input.repliersFilters
    if (input.featured !== undefined) update.featured = input.featured
    if (input.orderIndex !== undefined) update.orderIndex = input.orderIndex
    if (input.status !== undefined) update.status = input.status
    if (input.metaTitle !== undefined) update.metaTitle = input.metaTitle
    if (input.metaDescription !== undefined) update.metaDescription = input.metaDescription

    const doc = await AreaModel.findByIdAndUpdate(
      toObjectId(id),
      { $set: update },
      { returnDocument: 'after' },
    )
    return doc ? this.format(doc.toObject() as unknown as Record<string, unknown>) : null
  }

  async deleteCity(id: string): Promise<boolean> {
    const result = await AreaModel.deleteOne({ _id: toObjectId(id) })
    return result.deletedCount > 0
  }

  async getCityById(id: string): Promise<City | null> {
    if (!mongoose.isValidObjectId(id)) return null
    const doc = await AreaModel.findById(toObjectId(id))
    return doc ? this.format(doc.toObject() as unknown as Record<string, unknown>) : null
  }

  async getCityBySlug(slug: string): Promise<City | null> {
    const doc = await AreaModel.findOne({ slug: slug.toLowerCase() })
    return doc ? this.format(doc.toObject() as unknown as Record<string, unknown>) : null
  }

  /**
   * List cities.
   *
   * `withContentOnly` applies the parent-page gate: published **and** at least
   * one rich field filled in. When the gate would return nothing (a fresh
   * environment or a tenant that has not authored anything yet) the caller
   * gets the full published list instead, so the home page is never empty.
   */
  async getCities(filters: CityFilters = {}): Promise<{ cities: City[]; total: number }> {
    const limit = filters.limit ?? 100
    const offset = filters.offset ?? 0

    const baseQuery: Record<string, unknown> = {}
    if (filters.status) baseQuery.status = filters.status
    if (filters.featured !== undefined) baseQuery.featured = filters.featured

    const runQuery = async (query: Record<string, unknown>) => {
      const [docs, total] = await Promise.all([
        AreaModel.find(query).sort({ orderIndex: 1, createdAt: -1 }).skip(offset).limit(limit),
        AreaModel.countDocuments(query),
      ])
      return {
        cities: docs.map((d) =>
          this.format(d.toObject() as unknown as Record<string, unknown>),
        ),
        total,
      }
    }

    if (!filters.withContentOnly) return runQuery(baseQuery)

    const gated = await runQuery({ ...baseQuery, ...FEATURED_ON_PARENT_QUERY })
    if (gated.total > 0) return gated
    // Nothing authored yet — fall back to the ungated list.
    return runQuery(baseQuery)
  }

  private format(doc: Record<string, unknown>): City {
    const id = (doc._id ?? doc.id) as { toString(): string }
    const filters = (doc.repliersFilters ?? {}) as Record<string, unknown>
    const city: City = {
      id: id.toString(),
      orgId: doc.orgId ? String(doc.orgId) : undefined,
      name: doc.name as string,
      slug: doc.slug as string,
      county: (doc.county as string) ?? null,
      description: (doc.description as string) ?? null,
      imageUrl: (doc.imageUrl as string) ?? null,
      guideContent: (doc.guideContent as string) ?? null,
      guideTitle: (doc.guideTitle as string) ?? null,
      features: (doc.features as string[]) ?? [],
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
      metaTitle: (doc.metaTitle as string) ?? null,
      metaDescription: (doc.metaDescription as string) ?? null,
      createdAt: new Date(doc.createdAt as Date),
      updatedAt: new Date(doc.updatedAt as Date),
    }
    city.hasContent = hasRichContent(city)
    return city
  }
}

/** Legacy alias — same collection, same behaviour. */
export { CitiesRepository as AreasRepository }
