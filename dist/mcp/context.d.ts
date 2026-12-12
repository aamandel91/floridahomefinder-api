import { type Logger } from 'pino';
import AdminSettingsService from '../services/adminSettings.js';
import MlsSubdivisionCurationService from '../services/mlsSubdivisionCuration.js';
import { SeoMetaTemplatesService } from '../services/seoMetaTemplates.js';
import RepliersListings from '../services/repliers/listings.js';
/**
 * Minimal service graph for the MCP server.
 *
 * Deliberately does NOT import services/instances.ts: that module has import
 * time side effects (stdout pino logger, Elasticsearch client, school-cache
 * warming, JWT key access) that are unwanted here — stdout logging in
 * particular corrupts the stdio JSON-RPC transport.
 */
export interface McpContext {
    logger: Logger;
    adminSettings: AdminSettingsService;
    curation: MlsSubdivisionCurationService;
    seoTemplates: SeoMetaTemplatesService;
    listings: RepliersListings;
}
export declare function getMcpContext(opts?: {
    logToStderr?: boolean;
}): McpContext;
//# sourceMappingURL=context.d.ts.map