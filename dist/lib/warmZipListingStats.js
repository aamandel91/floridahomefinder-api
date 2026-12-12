import config from '../config.js';
import { listingsService } from '../services/instances.js';
import { RplStatus } from '../types/repliers.js';
/** ZIPs used by baseline PDP/club fixtures and dense club inventory. */
export const WARM_ZIP_CODES = [
    '33021',
    '33067',
    '33433',
    '33486',
    '33496',
    '33431',
    '33498',
    '33327',
    '33316',
    '33441',
];
const PAUSE_MS = 250;
/**
 * Pre-warms Redis search cache for active listing statistics scoped to ZIP.
 * Matches the four-stat / PDP market strip query shape (statistics-only).
 */
export async function warmZipListingStats() {
    const startedAt = Date.now();
    const boardIds = config.settings.defaults.boardId;
    const results = [];
    for (const zip of WARM_ZIP_CODES) {
        const t = Date.now();
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await listingsService.search({
                zip: [zip],
                status: [RplStatus.A],
                type: 'sale',
                boardId: boardIds,
                listings: false,
                resultsPerPage: 1,
                statistics: 'med-listPrice,avg-daysOnMarket,avg-priceSqft',
            });
            results.push({ zip, status: 'warmed', ms: Date.now() - t });
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            results.push({
                zip,
                status: `error:${msg.slice(0, 80)}`,
                ms: Date.now() - t,
            });
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    return {
        warmed: results.filter((r) => r.status === 'warmed').length,
        errors: results.filter((r) => r.status.startsWith('error')).length,
        durationMs: Date.now() - startedAt,
        results,
    };
}
//# sourceMappingURL=warmZipListingStats.js.map