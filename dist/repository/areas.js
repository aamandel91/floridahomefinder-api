import mongoose from 'mongoose';
import { AreaModel } from '../models/Area.js';
import { FEATURED_ON_PARENT_QUERY, hasRichContent } from '../lib/hasRichContent.js';
function slugify(name) {
    return name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-');
}
function toObjectId(id) {
    return new mongoose.Types.ObjectId(id);
}
/**
 * Repository for the admin-managed City (legacy "Area") documents.
 *
 * `AreasRepository` is kept as an alias so existing imports keep working —
 * both point at the same collection.
 */
export class CitiesRepository {
    async createCity(input) {
        const slug = input.slug || slugify(input.name);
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
        });
        return this.format(doc.toObject());
    }
    async updateCity(id, input) {
        const update = {};
        if (input.name !== undefined)
            update.name = input.name;
        if (input.slug !== undefined)
            update.slug = input.slug;
        if (input.county !== undefined)
            update.county = input.county;
        if (input.description !== undefined)
            update.description = input.description;
        if (input.imageUrl !== undefined)
            update.imageUrl = input.imageUrl;
        if (input.guideContent !== undefined)
            update.guideContent = input.guideContent;
        if (input.guideTitle !== undefined)
            update.guideTitle = input.guideTitle;
        if (input.features !== undefined)
            update.features = input.features;
        if (input.boundary !== undefined)
            update.boundary = input.boundary;
        if (input.excludeBoundary !== undefined)
            update.excludeBoundary = input.excludeBoundary;
        if (input.repliersFilters !== undefined)
            update.repliersFilters = input.repliersFilters;
        if (input.featured !== undefined)
            update.featured = input.featured;
        if (input.orderIndex !== undefined)
            update.orderIndex = input.orderIndex;
        if (input.status !== undefined)
            update.status = input.status;
        if (input.metaTitle !== undefined)
            update.metaTitle = input.metaTitle;
        if (input.metaDescription !== undefined)
            update.metaDescription = input.metaDescription;
        const doc = await AreaModel.findByIdAndUpdate(toObjectId(id), { $set: update }, { new: true });
        return doc ? this.format(doc.toObject()) : null;
    }
    async deleteCity(id) {
        const result = await AreaModel.deleteOne({ _id: toObjectId(id) });
        return result.deletedCount > 0;
    }
    async getCityById(id) {
        if (!mongoose.isValidObjectId(id))
            return null;
        const doc = await AreaModel.findById(toObjectId(id));
        return doc ? this.format(doc.toObject()) : null;
    }
    async getCityBySlug(slug) {
        const doc = await AreaModel.findOne({ slug: slug.toLowerCase() });
        return doc ? this.format(doc.toObject()) : null;
    }
    /**
     * List cities.
     *
     * `withContentOnly` applies the parent-page gate: published **and** at least
     * one rich field filled in. When the gate would return nothing (a fresh
     * environment or a tenant that has not authored anything yet) the caller
     * gets the full published list instead, so the home page is never empty.
     */
    async getCities(filters = {}) {
        const limit = filters.limit ?? 100;
        const offset = filters.offset ?? 0;
        const baseQuery = {};
        if (filters.status)
            baseQuery.status = filters.status;
        if (filters.featured !== undefined)
            baseQuery.featured = filters.featured;
        const runQuery = async (query) => {
            const [docs, total] = await Promise.all([
                AreaModel.find(query).sort({ orderIndex: 1, createdAt: -1 }).skip(offset).limit(limit),
                AreaModel.countDocuments(query),
            ]);
            return {
                cities: docs.map((d) => this.format(d.toObject())),
                total,
            };
        };
        if (!filters.withContentOnly)
            return runQuery(baseQuery);
        const gated = await runQuery({ ...baseQuery, ...FEATURED_ON_PARENT_QUERY });
        if (gated.total > 0)
            return gated;
        // Nothing authored yet — fall back to the ungated list.
        return runQuery(baseQuery);
    }
    format(doc) {
        const id = (doc._id ?? doc.id);
        const filters = (doc.repliersFilters ?? {});
        const city = {
            id: id.toString(),
            orgId: doc.orgId ? String(doc.orgId) : undefined,
            name: doc.name,
            slug: doc.slug,
            county: doc.county ?? null,
            description: doc.description ?? null,
            imageUrl: doc.imageUrl ?? null,
            guideContent: doc.guideContent ?? null,
            guideTitle: doc.guideTitle ?? null,
            features: doc.features ?? [],
            boundary: doc.boundary ?? null,
            excludeBoundary: doc.excludeBoundary ?? null,
            repliersFilters: {
                city: filters.city ?? undefined,
                area: filters.area ?? undefined,
                neighborhood: filters.neighborhood ?? undefined,
                zip: filters.zip ?? undefined,
                map: filters.map ?? undefined,
                minPrice: filters.minPrice ?? undefined,
                maxPrice: filters.maxPrice ?? undefined,
                minBeds: filters.minBeds ?? undefined,
                maxBeds: filters.maxBeds ?? undefined,
                minBaths: filters.minBaths ?? undefined,
                maxBaths: filters.maxBaths ?? undefined,
                class: filters.class ?? undefined,
                propertyType: filters.propertyType ?? undefined,
                status: filters.status ?? undefined,
                sortBy: filters.sortBy ?? undefined,
            },
            featured: doc.featured ?? false,
            orderIndex: doc.orderIndex ?? 0,
            status: doc.status,
            metaTitle: doc.metaTitle ?? null,
            metaDescription: doc.metaDescription ?? null,
            createdAt: new Date(doc.createdAt),
            updatedAt: new Date(doc.updatedAt),
        };
        city.hasContent = hasRichContent(city);
        return city;
    }
}
/** Legacy alias — same collection, same behaviour. */
export { CitiesRepository as AreasRepository };
//# sourceMappingURL=areas.js.map