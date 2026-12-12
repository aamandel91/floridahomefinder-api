import { activeCities, slugify } from '../config/activeMarkets.js';
import { statsService } from '../services/instances.js';
const PAUSE_MS = 300;
export async function warmCityMarketStats(opts) {
    const startedAt = Date.now();
    const targets = activeCities.slice(0, opts?.limit ?? activeCities.length);
    const results = [];
    for (const entry of targets) {
        const slug = slugify(entry.name);
        const t = Date.now();
        try {
            await statsService.cityStats(entry.name, slug);
            results.push({ slug, status: 'warmed', ms: Date.now() - t });
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            results.push({
                slug,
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
//# sourceMappingURL=warmCityMarketStats.js.map