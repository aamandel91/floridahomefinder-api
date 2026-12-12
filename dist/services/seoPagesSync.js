import { ClubModel } from '../models/Club.js';
import { readClubHeadline } from '../lib/clubHeadlineStats.js';
import { computeSeoPageIndexState } from '../lib/seoPageIndexState.js';
import { normalizeSeoPagePath, } from './elasticsearch/seoPages.js';
import { mlsSubdivisionCurationService } from './instances.js';
import { CitiesRepository } from '../repository/areas.js';
import { CLUB_PRICE_FILTER_SLUGS, clubFilterTypeSlugs, clubPathFiltersToRepliers, } from '../lib/clubPathFilters.js';
import config from '../config.js';
function clubFilterQueryString(extra) {
    const params = new URLSearchParams();
    const filters = clubPathFiltersToRepliers(extra);
    for (const [key, value] of Object.entries(filters)) {
        if (value == null)
            continue;
        if (Array.isArray(value))
            params.set(key, value.map(String).join(','));
        else
            params.set(key, String(value));
    }
    return params.toString();
}
async function fetchClubFilterCount(clubSlug, extra) {
    const qs = clubFilterQueryString(extra);
    if (!qs)
        return 0;
    const port = config.app.port ?? 8080;
    const base = process.env.INTERNAL_API_URL || `http://127.0.0.1:${port}`;
    const url = `${base}/api/clubs/slug/${encodeURIComponent(clubSlug)}/listings?resultsPerPage=1&${qs}`;
    try {
        const res = await fetch(url);
        if (!res.ok)
            return 0;
        const data = (await res.json());
        return typeof data.count === 'number' ? data.count : 0;
    }
    catch {
        return 0;
    }
}
async function citySlugByAreaId(repo) {
    const { cities } = await repo.getCities({ status: 'published' });
    return new Map(cities.map((c) => [c.id, c.slug]));
}
export async function syncSeoPages(seoPages) {
    await seoPages.ensureIndex();
    const citiesRepo = new CitiesRepository();
    const citySlugByArea = await citySlugByAreaId(citiesRepo);
    const clubs = await ClubModel.find({ status: 'published' })
        .select('_id slug areaId name')
        .lean();
    const nowIso = new Date().toISOString();
    const docs = [];
    const errors = [];
    let skipped = 0;
    for (const club of clubs) {
        const citySlug = citySlugByArea.get(String(club.areaId));
        if (!citySlug) {
            skipped += 1;
            continue;
        }
        const clubPath = normalizeSeoPagePath(`/${citySlug}/${club.slug}`);
        const headline = readClubHeadline(club.slug);
        const clubCount = headline?.activeCount ?? 0;
        const prevClub = await seoPages.getByPath(clubPath);
        const clubState = computeSeoPageIndexState(clubCount, prevClub ?? undefined);
        docs.push({
            path: clubPath,
            pageKind: 'club',
            activeCount: clubState.activeCount,
            indexable: clubState.indexable,
            graceUntil: clubState.graceUntil,
            lastmod: clubState.lastmod,
            updatedAt: nowIso,
        });
        try {
            const subdivisions = await mlsSubdivisionCurationService.listByClub(String(club._id));
            for (const sub of subdivisions) {
                if (!sub.slug?.trim())
                    continue;
                const subPath = normalizeSeoPagePath(`/${citySlug}/${club.slug}/${sub.slug.trim()}`);
                let subCount = sub.activeCount ?? 0;
                try {
                    const resolved = await mlsSubdivisionCurationService.getPublicContentBySlug(sub.slug.trim(), String(club._id));
                    if (resolved?.group?.activeCount != null) {
                        subCount = resolved.group.activeCount;
                    }
                }
                catch {
                    // Keep listByClub count (often 0) when resolve fails.
                }
                const prevSub = await seoPages.getByPath(subPath);
                const subState = computeSeoPageIndexState(subCount, prevSub ?? undefined);
                docs.push({
                    path: subPath,
                    pageKind: 'club-subdivision',
                    activeCount: subState.activeCount,
                    indexable: subState.indexable,
                    graceUntil: subState.graceUntil,
                    lastmod: subState.lastmod,
                    updatedAt: nowIso,
                });
            }
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            errors.push(`${club.slug}: subdivisions — ${msg}`);
        }
        for (const typeSlug of clubFilterTypeSlugs()) {
            const filterPath = normalizeSeoPagePath(`/${citySlug}/${club.slug}/${typeSlug}`);
            const count = await fetchClubFilterCount(club.slug, { filterType: typeSlug });
            const prev = await seoPages.getByPath(filterPath);
            const state = computeSeoPageIndexState(count, prev ?? undefined);
            docs.push({
                path: filterPath,
                pageKind: 'club-filter',
                activeCount: state.activeCount,
                indexable: state.indexable,
                graceUntil: state.graceUntil,
                lastmod: state.lastmod,
                updatedAt: nowIso,
            });
        }
        for (const priceSlug of CLUB_PRICE_FILTER_SLUGS) {
            const filterPath = normalizeSeoPagePath(`/${citySlug}/${club.slug}/${priceSlug}`);
            const count = await fetchClubFilterCount(club.slug, { filterPrice: priceSlug });
            const prev = await seoPages.getByPath(filterPath);
            const state = computeSeoPageIndexState(count, prev ?? undefined);
            docs.push({
                path: filterPath,
                pageKind: 'club-filter',
                activeCount: state.activeCount,
                indexable: state.indexable,
                graceUntil: state.graceUntil,
                lastmod: state.lastmod,
                updatedAt: nowIso,
            });
        }
    }
    const { indexed } = await seoPages.bulkUpsert(docs);
    return { written: indexed, skipped, errors };
}
//# sourceMappingURL=seoPagesSync.js.map