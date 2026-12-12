/**
 * Render Cron Job entrypoint: run site saved-search daily digests in-process.
 *
 * Calls the same logic as POST /api/cron/saved-search-digest (no HTTP).
 *
 * Usage:
 *   cd backend && npm run cron:saved-search-digest
 *
 * Optional env:
 *   DIGEST_LIMIT=100  — max searches processed per run (1–100)
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import config from '../config.js';
import { connectDB } from '../providers/db.js';
import { siteSavedSearchDigestService } from '../services/instances.js';
async function main() {
    const raw = Number(process.env['DIGEST_LIMIT'] || 100);
    const limit = Math.min(100, Math.max(1, Number.isFinite(raw) ? raw : 100));
    await connectDB(config);
    console.log(`[saved-search-digest] starting (limit=${limit})`);
    const result = await siteSavedSearchDigestService.processDueDigests(limit);
    console.log('[saved-search-digest] done', result);
    await mongoose.disconnect();
    process.exit(result.errors > 0 ? 1 : 0);
}
main().catch(async (err) => {
    console.error('[saved-search-digest] fatal:', err);
    try {
        await mongoose.disconnect();
    }
    catch {
        /* ignore */
    }
    process.exit(1);
});
//# sourceMappingURL=runSavedSearchDigest.js.map