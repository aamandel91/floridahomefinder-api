/**
 * Patch cities[] onto existing mls_subdivision_groups from the offline extract
 * (frontend/data/mls-communities.json) without wiping LLM labels.
 *
 * Usage: npm run hydrate:mls-subdivision-cities
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import config from '../config.js';
import { logger } from '../services/instances.js';
import { MlsSubdivisionGroupModel } from '../models/MlsSubdivisionGroup.js';
const __dirname = dirname(fileURLToPath(import.meta.url));
const extractPath = join(__dirname, '../../../frontend/data/mls-communities.json');
async function main() {
    if (!existsSync(extractPath)) {
        throw new Error(`Missing extract: ${extractPath}`);
    }
    const extract = JSON.parse(readFileSync(extractPath, 'utf8'));
    const citiesByName = new Map();
    for (const c of extract.communities || []) {
        const name = (c.name || '').trim();
        if (!name)
            continue;
        const cities = [
            ...new Set((c.cities || [])
                .map((x) => (x.city || '').trim())
                .filter(Boolean)),
        ].sort((a, b) => a.localeCompare(b));
        if (cities.length)
            citiesByName.set(name, cities);
    }
    logger.info({ namesWithCities: citiesByName.size }, 'Loaded city membership from mls-communities.json');
    await mongoose.connect(config.db.uri);
    const docs = await MlsSubdivisionGroupModel.find({})
        .select({ _id: 1, raw: 1, cities: 1 })
        .lean();
    const ops = [];
    let missing = 0;
    for (const doc of docs) {
        const citySet = new Set();
        for (const raw of doc.raw || []) {
            for (const city of citiesByName.get(raw) || [])
                citySet.add(city);
        }
        const cities = [...citySet].sort((a, b) => a.localeCompare(b));
        if (!cities.length) {
            missing += 1;
            continue;
        }
        const prev = (doc.cities || []).join('|');
        const next = cities.join('|');
        if (prev === next)
            continue;
        ops.push({
            updateOne: {
                filter: { _id: doc._id },
                update: { $set: { cities } },
            },
        });
    }
    let updated = 0;
    const chunk = 1000;
    for (let i = 0; i < ops.length; i += chunk) {
        const slice = ops.slice(i, i + chunk);
        const result = await MlsSubdivisionGroupModel.bulkWrite(slice, {
            ordered: false,
        });
        updated += result.modifiedCount || 0;
        logger.info({ batch: Math.floor(i / chunk) + 1, modified: result.modifiedCount }, 'bulkWrite progress');
    }
    logger.info({ updated, missing, total: docs.length }, 'Hydrated cities[]');
    await mongoose.disconnect();
    process.exit(0);
}
main().catch(async (err) => {
    logger.error({ err }, 'hydrateMlsSubdivisionCities failed');
    try {
        await mongoose.disconnect();
    }
    catch {
        /* ignore */
    }
    process.exit(1);
});
//# sourceMappingURL=hydrateMlsSubdivisionCities.js.map