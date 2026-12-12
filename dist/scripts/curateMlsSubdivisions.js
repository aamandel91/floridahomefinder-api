/**
 * Rebuild MLS subdivision / community curation for the admin search area
 * and persist to Mongo (mls_subdivision_groups + AdminSetting).
 *
 * Usage:
 *   npm run curate:mls-subdivisions
 *   npm run curate:mls-subdivisions -- --no-llm
 *   npm run curate:mls-subdivisions -- --llm-limit 100
 */
import mongoose from 'mongoose';
import config from '../config.js';
import { logger, adminSettingsService, mlsSubdivisionCurationService } from '../services/instances.js';
async function main() {
    const args = process.argv.slice(2);
    const noLlm = args.includes('--no-llm');
    const limitIdx = args.indexOf('--llm-limit');
    const llmLimit = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 300;
    logger.info({ mongo: Boolean(config.db.uri), llm: !noLlm, llmLimit }, 'Starting MLS subdivision curation');
    await mongoose.connect(config.db.uri);
    // Touch admin settings so defaults load if needed
    const searchArea = await adminSettingsService.getSearchAreaConfig();
    logger.info({
        counties: searchArea.selectedCounties,
        cities: searchArea.selectedCities?.length ?? 0,
        hasIncludePolygon: Boolean(searchArea.includePolygon?.length),
        bounds: searchArea.bounds,
    }, 'Search area scope');
    const map = await mlsSubdivisionCurationService.rebuild({
        llm: !noLlm,
        llmLimit,
        updatedBy: 'script:curateMlsSubdivisions',
    });
    logger.info({ stats: map.stats, curatedAt: map.curatedAt }, 'Done');
    await mongoose.disconnect();
    process.exit(0);
}
main().catch(async (err) => {
    logger.error({ err }, 'MLS subdivision curation failed');
    try {
        await mongoose.disconnect();
    }
    catch {
        /* ignore */
    }
    process.exit(1);
});
//# sourceMappingURL=curateMlsSubdivisions.js.map