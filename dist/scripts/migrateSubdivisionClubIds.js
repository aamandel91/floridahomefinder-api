/**
 * Backfill `clubId` on curated subdivision documents.
 *
 * The City → Club → Subdivision restructure moved subdivisions under clubs.
 * Documents created before that change have no parent. This script assigns
 * one by matching the subdivision's raw MLS spellings (and its label) against
 * each club's `repliersFilters.neighborhood` / `name` within the same city.
 *
 * Matching is deliberately conservative — a subdivision that cannot be matched
 * confidently is left WITHOUT a club (and therefore without a public nested
 * URL) rather than being attached to the wrong one.
 *
 * Usage:
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts            # dry run
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts --apply    # write
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts --apply --overwrite
 */
import mongoose from 'mongoose';
import { MlsSubdivisionGroupModel } from '../models/MlsSubdivisionGroup.js';
import { SubdivisionContentModel } from '../models/SubdivisionContent.js';
import { AreaModel } from '../models/Area.js';
import { ClubModel } from '../models/Club.js';
const apply = process.argv.includes('--apply');
const overwrite = process.argv.includes('--overwrite');
function normalise(value) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}
/** Strip trailing community words so "Boca West Country Club" ≈ "Boca West". */
function coreName(value) {
    return normalise(value)
        .replace(/\b(country|golf|tennis|beach|yacht|club|community|estates|village)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
async function loadClubs() {
    const cities = await AreaModel.find({}, { slug: 1 }).lean();
    const citySlugById = new Map(cities.map((c) => [String(c._id), String(c.slug)]));
    const clubs = await ClubModel.find({}, { name: 1, areaId: 1, 'repliersFilters.neighborhood': 1 }).lean();
    return clubs.map((club) => ({
        id: String(club._id),
        name: String(club.name),
        core: coreName(String(club.name)),
        citySlug: citySlugById.get(String(club.areaId)) ?? '',
        neighborhoods: (club.repliersFilters?.neighborhood ?? []).map((n) => normalise(String(n))),
    }));
}
/**
 * Score how strongly a subdivision belongs to a club.
 *   6 — a raw MLS spelling exactly matches one of the club's neighborhoods
 *   4 — the labels share the same core name
 *   3 — a raw spelling starts with the club core name (or vice versa)
 *   0 — no signal
 */
function scoreSubdivision(club, label, raws) {
    const rawSet = new Set(raws.map(normalise));
    if (club.neighborhoods.some((n) => rawSet.has(n)))
        return 6;
    const labelCore = coreName(label);
    if (labelCore && club.core && labelCore === club.core)
        return 4;
    const rawCores = raws.map(coreName).filter(Boolean);
    if (club.core &&
        rawCores.some((r) => r === club.core || r.includes(club.core) || club.core.includes(r))) {
        return 3;
    }
    return 0;
}
async function main() {
    await mongoose.connect(process.env.MONGODB_URI ?? process.env.MONGO_URI ?? '');
    console.log(`[migrateSubdivisionClubIds] ${apply ? 'APPLY' : 'DRY RUN'}` +
        `${overwrite ? ' (overwriting existing clubId)' : ''}`);
    const clubs = await loadClubs();
    const clubsByCity = new Map();
    for (const club of clubs) {
        const list = clubsByCity.get(club.citySlug) ?? [];
        list.push(club);
        clubsByCity.set(club.citySlug, list);
    }
    const contents = await SubdivisionContentModel.find({}).lean();
    const groups = await MlsSubdivisionGroupModel.find({}).lean();
    const groupByLabel = new Map(groups.map((g) => [normalise(String(g.label)), g]));
    let assigned = 0;
    let ambiguous = 0;
    let unmatched = 0;
    let skipped = 0;
    let noCity = 0;
    for (const content of contents) {
        const label = String(content.label ?? '');
        const group = groupByLabel.get(normalise(label));
        const raws = (group?.raw ?? [label]).map(String);
        const cities = (content.cities ?? []).map(String);
        if (cities.length !== 1) {
            // Ambiguous city = we cannot pick a club safely.
            noCity += 1;
            console.log(`SKIP (city count ${cities.length}): ${label}`);
            continue;
        }
        if (content.clubId && !overwrite) {
            skipped += 1;
            continue;
        }
        const citySlug = cities[0]
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9\s-]/g, '')
            .replace(/\s+/g, '-');
        const candidates = clubsByCity.get(citySlug) ?? [];
        if (!candidates.length) {
            unmatched += 1;
            console.log(`NO CLUBS in ${citySlug}: ${label}`);
            continue;
        }
        const scored = candidates
            .map((club) => ({ club, score: scoreSubdivision(club, label, raws) }))
            .filter((s) => s.score > 0)
            .sort((a, b) => b.score - a.score);
        if (!scored.length) {
            unmatched += 1;
            console.log(`UNMATCHED (${citySlug}): ${label}`);
            continue;
        }
        if (scored.length > 1 && scored[0].score === scored[1].score) {
            ambiguous += 1;
            console.log(`AMBIGUOUS (${citySlug}): ${label} → ` +
                scored
                    .filter((s) => s.score === scored[0].score)
                    .map((s) => s.club.name)
                    .join(' | '));
            continue;
        }
        const winner = scored[0].club;
        assigned += 1;
        console.log(`ASSIGN (${citySlug}): ${label} → ${winner.name} [score ${scored[0].score}]`);
        if (apply) {
            await SubdivisionContentModel.updateOne({ _id: content._id }, { $set: { clubId: new mongoose.Types.ObjectId(winner.id) } });
            if (group) {
                await MlsSubdivisionGroupModel.updateOne({ _id: group._id }, { $set: { clubId: new mongoose.Types.ObjectId(winner.id) } });
            }
        }
    }
    console.log(`\nDone. assigned=${assigned} ambiguous=${ambiguous} unmatched=${unmatched} ` +
        `skipped(existing)=${skipped} skipped(multi-city)=${noCity} total=${contents.length}`);
    if (!apply)
        console.log('Re-run with --apply to write these changes.');
    await mongoose.disconnect();
}
main().catch(async (err) => {
    console.error('[migrateSubdivisionClubIds] failed', err);
    await mongoose.disconnect().catch(() => { });
    process.exit(1);
});
//# sourceMappingURL=migrateSubdivisionClubIds.js.map