/**
 * One-time script: sync listings from Repliers → Elasticsearch.
 *
 * Run with:
 *   npx tsx src/scripts/syncListingsToES.ts
 *
 * Optional env overrides:
 *   SYNC_HOURS_BACK=48   how many hours of history to fetch (default 48)
 *   SYNC_PAGE_SIZE=500   listings per Repliers page (default 500)
 */
import 'dotenv/config';
import config from '../config.js';
import { getElasticsearchClient } from '../providers/elasticsearch.js';
import { ElasticsearchListingsService } from '../services/elasticsearch/listings.js';
import RepliersListings from '../services/repliers/listings.js';
import { XFFProvider } from '../lib/xffprovider.js';
import { RplStatus } from '../types/repliers.js';
import dayjs from 'dayjs';
const HOURS_BACK = parseInt(process.env['SYNC_HOURS_BACK'] || '48');
const PAGE_SIZE = parseInt(process.env['SYNC_PAGE_SIZE'] || '500');
async function main() {
    const updatedOnMin = dayjs().subtract(HOURS_BACK, 'hours').format('YYYY-MM-DD');
    const boardIds = config.settings.defaults.boardId;
    console.log(`\n🔄  Elasticsearch listing sync`);
    console.log(`    ES:          ${config.elasticsearch.url}`);
    console.log(`    Boards:      ${boardIds.join(', ')}`);
    console.log(`    Since:       ${updatedOnMin}`);
    console.log(`    Page size:   ${PAGE_SIZE}\n`);
    const xff = new XFFProvider();
    const repliersClient = new RepliersListings(config, xff);
    const esClient = getElasticsearchClient();
    const esService = new ElasticsearchListingsService(esClient);
    console.log('📋  Ensuring Elasticsearch index exists...');
    await esService.ensureIndex();
    console.log('✅  Index ready.\n');
    let totalIndexed = 0;
    let totalSkipped = 0;
    let totalErrors = 0;
    for (const boardId of boardIds) {
        let page = 1;
        let numPages = 1;
        console.log(`📦  Board ${boardId}`);
        while (page <= numPages) {
            const result = await repliersClient.search({
                boardId: [boardId],
                status: [RplStatus.A, RplStatus.U],
                minUpdatedOn: updatedOnMin,
                pageNum: page,
                resultsPerPage: PAGE_SIZE,
                listings: true,
                fields: [
                    'mlsNumber', 'status', 'lastStatus', 'listDate', 'soldPrice',
                    'listPrice', 'daysOnMarket', 'type', 'address', 'details',
                    'images', 'history', 'office', 'timestamps', 'boardId'
                ].join(',')
            });
            numPages = result.numPages || 1;
            const listings = (result.listings || []);
            process.stdout.write(`    Page ${String(page).padStart(4)} / ${numPages}  ` +
                `(${listings.length} listings)  →  `);
            if (listings.length === 0) {
                console.log('skip');
                break;
            }
            try {
                const withBoard = listings.map((l) => ({ ...l, boardId }));
                const { indexed, skipped } = await esService.bulkUpsert(withBoard);
                totalIndexed += indexed;
                totalSkipped += skipped;
                console.log(`indexed ${indexed}  skipped ${skipped}`);
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                console.log(`ERROR: ${msg}`);
                totalErrors++;
            }
            page++;
        }
        console.log();
    }
    console.log('─'.repeat(50));
    console.log(`✅  Done.`);
    console.log(`    Indexed: ${totalIndexed}`);
    console.log(`    Skipped: ${totalSkipped} (no valid address slug)`);
    if (totalErrors > 0) {
        console.log(`    Errors:  ${totalErrors} pages failed`);
    }
    console.log();
}
main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
//# sourceMappingURL=syncListingsToES.js.map