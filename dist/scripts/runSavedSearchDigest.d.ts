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
//# sourceMappingURL=runSavedSearchDigest.d.ts.map