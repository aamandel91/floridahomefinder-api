import mongoose from 'mongoose';
import { ClubModel } from '../models/Club.js';
import { AreaModel } from '../models/Area.js';
import { MlsSubdivisionGroupModel } from '../models/MlsSubdivisionGroup.js';
import { pickMatchingClub } from '../lib/clubMatch.js';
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
export class ClubsRepository {
    async createClub(input) {
        const slug = input.slug || slugify(input.name);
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
        });
        return this.format(doc.toObject());
    }
    async updateClub(id, input) {
        const update = {};
        if (input.areaId !== undefined)
            update.areaId = toObjectId(input.areaId);
        if (input.name !== undefined)
            update.name = input.name;
        if (input.slug !== undefined)
            update.slug = input.slug;
        if (input.description !== undefined)
            update.description = input.description;
        if (input.imageUrl !== undefined)
            update.imageUrl = input.imageUrl;
        if (input.guideContent !== undefined)
            update.guideContent = input.guideContent;
        if (input.guideTitle !== undefined)
            update.guideTitle = input.guideTitle;
        if (input.amenities !== undefined)
            update.amenities = input.amenities;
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
        if (input.membershipRequired !== undefined)
            update.membershipRequired = input.membershipRequired;
        if (input.membershipType !== undefined)
            update.membershipType = input.membershipType;
        if (input.tier !== undefined)
            update.tier = input.tier;
        if (input.duesRange !== undefined)
            update.duesRange = input.duesRange;
        if (input.metaTitle !== undefined)
            update.metaTitle = input.metaTitle;
        if (input.metaDescription !== undefined)
            update.metaDescription = input.metaDescription;
        if (input.heroMedia !== undefined)
            update.heroMedia = input.heroMedia;
        if (input.aiSummary !== undefined)
            update.aiSummary = input.aiSummary;
        if (input.keyFacts !== undefined)
            update.keyFacts = input.keyFacts;
        if (input.highlights !== undefined)
            update.highlights = input.highlights;
        if (input.videos !== undefined)
            update.videos = input.videos;
        if (input.gallery !== undefined)
            update.gallery = input.gallery;
        if (input.feeRows !== undefined)
            update.feeRows = input.feeRows;
        if (input.feesVerifiedOn !== undefined)
            update.feesVerifiedOn = input.feesVerifiedOn;
        if (input.feesSource !== undefined)
            update.feesSource = input.feesSource;
        if (input.amenityDetails !== undefined)
            update.amenityDetails = input.amenityDetails;
        if (input.nearbyPlaces !== undefined)
            update.nearbyPlaces = input.nearbyPlaces;
        if (input.schools !== undefined)
            update.schools = input.schools;
        if (input.faqs !== undefined)
            update.faqs = input.faqs;
        if (input.prosCons !== undefined)
            update.prosCons = input.prosCons;
        if (input.bestFor !== undefined)
            update.bestFor = input.bestFor;
        if (input.gateAddress !== undefined)
            update.gateAddress = input.gateAddress;
        if (input.gateCoords !== undefined)
            update.gateCoords = input.gateCoords;
        if (input.lastReviewedAt !== undefined)
            update.lastReviewedAt = input.lastReviewedAt;
        if (input.sourcesNote !== undefined)
            update.sourcesNote = input.sourcesNote;
        if (input.documents !== undefined)
            update.documents = input.documents;
        if (input.subPages !== undefined)
            update.subPages = input.subPages;
        const doc = await ClubModel.findByIdAndUpdate(toObjectId(id), { $set: update }, { new: true });
        return doc ? this.format(doc.toObject()) : null;
    }
    async deleteClub(id) {
        const result = await ClubModel.deleteOne({ _id: toObjectId(id) });
        return result.deletedCount > 0;
    }
    /**
     * Delete every club that belongs to a city. Called when a city is deleted so
     * no club is left pointing at a missing parent.
     */
    async deleteClubsByCityId(cityId) {
        await ClubModel.deleteMany({ areaId: toObjectId(cityId) });
    }
    /** @deprecated Legacy name — use `deleteClubsByCityId`. */
    async deleteClubsByAreaId(areaId) {
        await this.deleteClubsByCityId(areaId);
    }
    async getClubById(id) {
        if (!mongoose.isValidObjectId(id))
            return null;
        const doc = await ClubModel.findById(toObjectId(id));
        return doc
            ? await this.withCitySlug(this.format(doc.toObject()))
            : null;
    }
    /**
     * Resolve a club by slug. When `citySlug` is supplied the club must also
     * belong to that city — this is what makes /{city}/{club} unambiguous.
     */
    async getClubBySlug(slug, citySlug) {
        const doc = await ClubModel.findOne({ slug: slug.toLowerCase() });
        if (!doc)
            return null;
        let club = this.format(doc.toObject());
        const citySlugValue = await this.resolveCitySlug(club.areaId);
        if (citySlug && citySlugValue && citySlugValue !== citySlug.toLowerCase())
            return null;
        club = { ...club, citySlug: citySlugValue };
        return club;
    }
    /** Resolve the city slug for a club using its parent `areaId`. */
    async resolveCitySlug(areaId) {
        if (!mongoose.isValidObjectId(areaId))
            return null;
        const city = await AreaModel.findById(areaId).select('slug').lean();
        return city?.slug ?? null;
    }
    async withCitySlug(club) {
        return { ...club, citySlug: await this.resolveCitySlug(club.areaId) };
    }
    /**
     * Attach the parent city slug to a batch of clubs using one query.
     * Every list response carries `citySlug` so callers can build the nested
     * /{city}/{club} URL without a per-row lookup.
     */
    async attachCitySlugs(clubs) {
        const ids = [...new Set(clubs.map((c) => c.areaId))].filter((id) => mongoose.isValidObjectId(id));
        if (!ids.length)
            return clubs;
        const cities = await AreaModel.find({ _id: { $in: ids } }, { slug: 1 }).lean();
        const slugById = new Map(cities.map((c) => [String(c._id), String(c.slug)]));
        return clubs.map((club) => ({
            ...club,
            citySlug: slugById.get(club.areaId) ?? null,
        }));
    }
    async getClubs(filters = {}) {
        const limit = filters.limit ?? 100;
        const offset = filters.offset ?? 0;
        const baseQuery = {};
        if (filters.areaId)
            baseQuery.areaId = toObjectId(filters.areaId);
        if (filters.status)
            baseQuery.status = filters.status;
        if (filters.featured !== undefined)
            baseQuery.featured = filters.featured;
        const runQuery = async (query) => {
            const [docs, total] = await Promise.all([
                ClubModel.find(query).sort({ orderIndex: 1, createdAt: -1 }).skip(offset).limit(limit),
                ClubModel.countDocuments(query),
            ]);
            const clubs = docs.map((d) => this.format(d.toObject()));
            return {
                // Resolve parent city slugs in one query so every list consumer can
                // build the nested /{city}/{club} URL without an extra lookup.
                clubs: await this.attachSubdivisionRaws(await this.attachCitySlugs(clubs)),
                total,
            };
        };
        if (!filters.withContentOnly)
            return runQuery(baseQuery);
        const gated = await runQuery({ ...baseQuery, ...FEATURED_ON_PARENT_QUERY });
        // Never gate the parent page empty: a city with no authored club content
        // still lists its published clubs rather than showing nothing.
        return gated.total > 0 ? gated : runQuery(baseQuery);
    }
    /**
     * Find the best-matching published club for a given property location.
     * A match is the boundary containing the point, or an exact neighborhood /
     * subdivision-group raw. See `pickMatchingClub`.
     */
    async getMatchingClub(opts) {
        const docs = await ClubModel.find({ status: 'published' }).sort({ orderIndex: 1, tier: 1 });
        const clubs = await this.attachSubdivisionRaws(docs.map((d) => this.format(d.toObject())));
        return pickMatchingClub(clubs, opts);
    }
    /** Exact MLS spellings from admin subdivision groups, keyed by club. */
    async attachSubdivisionRaws(clubs) {
        if (!clubs.length)
            return clubs;
        const ids = clubs
            .map((club) => club.id)
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .map((id) => new mongoose.Types.ObjectId(id));
        if (!ids.length)
            return clubs;
        const groups = await MlsSubdivisionGroupModel.find({ clubId: { $in: ids }, hidden: { $ne: true } }, { clubId: 1, raw: 1 }).lean();
        const byClub = new Map();
        for (const group of groups) {
            const id = String(group.clubId);
            const list = byClub.get(id) ?? [];
            for (const raw of group.raw ?? []) {
                const value = raw?.trim();
                if (value && !list.includes(value))
                    list.push(value);
            }
            byClub.set(id, list);
        }
        return clubs.map((club) => ({
            ...club,
            subdivisionRaws: byClub.get(club.id) ?? [],
        }));
    }
    format(doc) {
        const id = (doc._id ?? doc.id);
        const filters = (doc.repliersFilters ?? {});
        const areaId = String(doc.areaId);
        const club = {
            id: id.toString(),
            orgId: doc.orgId ? String(doc.orgId) : undefined,
            areaId,
            cityId: areaId,
            description: doc.description ?? null,
            name: doc.name,
            slug: doc.slug,
            imageUrl: doc.imageUrl ?? null,
            guideContent: doc.guideContent ?? null,
            guideTitle: doc.guideTitle ?? null,
            amenities: doc.amenities ?? [],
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
            membershipRequired: doc.membershipRequired ?? undefined,
            membershipType: doc.membershipType ?? undefined,
            tier: doc.tier ?? null,
            duesRange: doc.duesRange ?? undefined,
            metaTitle: doc.metaTitle ?? null,
            metaDescription: doc.metaDescription ?? null,
            heroMedia: doc.heroMedia ?? null,
            aiSummary: doc.aiSummary ?? null,
            keyFacts: doc.keyFacts ?? null,
            highlights: doc.highlights ?? [],
            videos: doc.videos ?? [],
            gallery: doc.gallery ?? [],
            feeRows: doc.feeRows ?? [],
            feesVerifiedOn: doc.feesVerifiedOn ?? null,
            feesSource: doc.feesSource ?? null,
            amenityDetails: doc.amenityDetails ?? [],
            nearbyPlaces: doc.nearbyPlaces ?? [],
            schools: doc.schools ?? [],
            faqs: doc.faqs ?? [],
            prosCons: doc.prosCons ?? null,
            bestFor: doc.bestFor ?? null,
            gateAddress: doc.gateAddress ?? null,
            gateCoords: doc.gateCoords ?? null,
            lastReviewedAt: doc.lastReviewedAt ?? null,
            sourcesNote: doc.sourcesNote ?? null,
            documents: doc.documents ?? [],
            subPages: doc.subPages ?? [],
            createdAt: new Date(doc.createdAt),
            updatedAt: new Date(doc.updatedAt),
        };
        club.hasContent = hasRichContent(club);
        return club;
    }
}
//# sourceMappingURL=clubs.js.map