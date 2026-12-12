/**
 * Pre-run script: populate City documents with full page data from Repliers.
 *
 * For each active city this script fetches and stores:
 *   - Total active listing count
 *   - Zip codes with active listings  (via aggregates=address.zip)
 *   - Neighborhoods                   (via /locations?type=neighborhood, per county)
 *   - Per-subtype listing counts      (for all Browse-by-Type subtypes)
 *
 * Run ONCE after initial deploy, then let the cron job (city-page-data-sync)
 * keep data fresh on a daily schedule.
 *
 * Usage:
 *   cd backend && npm run sync:city-page-data
 *
 * Optional env:
 *   CITY_FILTER=Miami,Fort Pierce   — only process these cities (comma-separated)
 */
import 'dotenv/config';
//# sourceMappingURL=syncCityPageData.d.ts.map