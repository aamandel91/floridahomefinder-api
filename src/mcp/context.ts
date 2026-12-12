import pino, { type Logger } from 'pino'
import config from '../config.js'
import AdminSettingsService from '../services/adminSettings.js'
import MlsSubdivisionCurationService from '../services/mlsSubdivisionCuration.js'
import { SeoMetaTemplatesService } from '../services/seoMetaTemplates.js'
import RepliersService from '../services/repliers.js'
import RepliersListings from '../services/repliers/listings.js'
import RepliersMessages from '../services/repliers/messages.js'
import RepliersClients from '../services/repliers/clients.js'
import RepliersFavorites from '../services/repliers/favorites.js'
import RepliersSearches from '../services/repliers/searches.js'
import RepliersEstimate from '../services/repliers/estimate.js'
import RepliersAgents from '../services/repliers/agents.js'
import { XFFProvider } from '../lib/xffprovider.js'

/**
 * Minimal service graph for the MCP server.
 *
 * Deliberately does NOT import services/instances.ts: that module has import
 * time side effects (stdout pino logger, Elasticsearch client, school-cache
 * warming, JWT key access) that are unwanted here — stdout logging in
 * particular corrupts the stdio JSON-RPC transport.
 */
export interface McpContext {
  logger: Logger
  adminSettings: AdminSettingsService
  curation: MlsSubdivisionCurationService
  seoTemplates: SeoMetaTemplatesService
  listings: RepliersListings
}

let cached: { key: string; ctx: McpContext } | null = null

export function getMcpContext(opts: { logToStderr?: boolean } = {}): McpContext {
  const key = opts.logToStderr ? 'stderr' : 'stdout'
  if (cached && cached.key === key) return cached.ctx

  const logger = opts.logToStderr
    ? pino({ level: config.app.loglevel || 'info' }, pino.destination(2))
    : pino({ level: config.app.loglevel || 'info' })

  const adminSettings = new AdminSettingsService(logger, config)
  const curation = new MlsSubdivisionCurationService(logger, config, adminSettings)

  const xff = new XFFProvider()
  const listings = new RepliersListings(config, xff)
  const repliersService = new RepliersService(
    listings,
    new RepliersMessages(config, xff),
    new RepliersClients(config, xff),
    new RepliersFavorites(config, xff),
    new RepliersSearches(config, xff),
    new RepliersEstimate(config, xff),
    new RepliersAgents(config, xff),
  )
  const seoTemplates = new SeoMetaTemplatesService(repliersService)

  const ctx: McpContext = { logger, adminSettings, curation, seoTemplates, listings }
  cached = { key, ctx }
  return ctx
}
