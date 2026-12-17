import pino from 'pino'
import config from '../config.js'
import { getElasticsearchClient } from '../providers/elasticsearch.js'
import { ElasticsearchListingsService } from './elasticsearch/listings.js'
import { ElasticsearchSeoPagesService } from './elasticsearch/seoPages.js'
import { jwtKeys } from '../middleware/auth.js'
import { otpStore } from '../providers/keyv.otp.js'
import { blocklist } from '../providers/keyv.blocklist.js'
import { BlocklistRepository } from '../repository/blocklist.js'
import { AclRepository } from '../repository/acl.js'
import { VtourRepository } from '../repository/vtour.js'
import { SyncRepository, PeopleSyncRepository } from '../repository/sync.js'
import { ContentPagesRepository } from '../repository/contentPages.js'

import RepliersListings from './repliers/listings.js'
import RepliersMessages from './repliers/messages.js'
import RepliersClients from './repliers/clients.js'
import RepliersFavorites from './repliers/favorites.js'
import RepliersSearches from './repliers/searches.js'
import RepliersEstimate from './repliers/estimate.js'
import RepliersAgents from './repliers/agents.js'
import RepliersService from './repliers.js'
import RepliersLocationsService from './repliersLocations.js'

import ListingsService from './listings.js'
import FavoritesService from './favorites.js'
import UserService from './user.js'
import EstimateService from './estimate.js'
import StatsService from './stats.js'
import AutosuggestService from './autosuggest.js'
import AgentService from './agent.js'
import VtourService from './vtour.js'
import SchoolsLookupService from './schoolsLookup.js'
import GoogleService from './google.js'
import MapboxService from './mapbox.js'
import BossService from './boss.js'
import SendGridService from './sendgrid.js'
import SyncService from './sync.js'
import SmtpService from './smtp.js'
import ContactService from './contact.js'
import SearchesService from './searches.js'
import AdminSettingsService from './adminSettings.js'
import MlsSubdivisionCurationService from './mlsSubdivisionCuration.js'
import AdminService from './admin.js'
import { SeoMetaTemplatesService } from './seoMetaTemplates.js'
import { AIContentService } from './aiContent.js'
import { BulkPageGenerationService } from './bulkPageGeneration.js'

import Codegen from './auth/codegen.js'
import TrafficSourceService from './trafficSource.js'
import AuthService from './auth.js'
import OAuthGoogleAdapter from './oauth/google.js'
import OAuthFacebookAdapter from './oauth/facebook.js'
import OAuthService from './oauth.js'
import MagicLinkService from './magicLink.js'
import RepliersClientsService from './repliersClients.js'

import { ListingAlertsService } from './listingAlerts.js'
import { CrmSavedSearchEmailService } from './crmSavedSearchEmail.js'
import { CrmSavedSearchBatchService } from './crmSavedSearchBatch.js'
import ExactSearchService from './exactSearch.js'
import { SiteSavedSearchDigestService } from './siteSavedSearchDigest.js'
import EventsCollectionService from './eventsCollection/eventsCollection.js'
import SelectClientRegistrationParams from './eventsCollection/selectors/selectClientRegistrationParams.js'
import BaseEventCollectionSelector from './eventsCollection/selectors/baseEventCollectionSelector.js'
import SelectScheduleEstimateNoteParams from './eventsCollection/selectors/selectScheduleEstimateNoteParams.js'
import BossWebhooksService from './boss/webhook.js'
import communitiesData, { revComunities } from './stats/communities.js'

// ─── Logger ───────────────────────────────────────────────────────────────────
// Over MCP stdio, stdout is the JSON-RPC channel: log to stderr there.
export const logger =
  process.env['MCP_STDIO'] === '1'
    ? pino({ level: config.app.loglevel || 'info' }, pino.destination(2))
    : pino({ level: config.app.loglevel || 'info' })

// ─── Low-level adapters ───────────────────────────────────────────────────────

const repliersListings = new RepliersListings(config)
const repliersMessages = new RepliersMessages(config)
const repliersClients = new RepliersClients(config)
const repliersFavorites = new RepliersFavorites(config)
const repliersSearches = new RepliersSearches(config)
const repliersEstimate = new RepliersEstimate(config)
const repliersAgents = new RepliersAgents(config)

// ─── Repliers aggregate service ───────────────────────────────────────────────
export const repliersService = new RepliersService(
  repliersListings,
  repliersMessages,
  repliersClients,
  repliersFavorites,
  repliersSearches,
  repliersEstimate,
  repliersAgents,
)

// ─── External services ────────────────────────────────────────────────────────
export const googleService = new GoogleService(config)
export const mapboxService = new MapboxService(config)
export const bossService = new BossService(config, logger)
export const sendgridService = new SendGridService(logger, config)
export const smtpService = new SmtpService(config)

// ─── Domain services ──────────────────────────────────────────────────────────
export const listingsService = new ListingsService(repliersService, config)
export const favoritesService = new FavoritesService(repliersService)
export const userService = new UserService(repliersService, config)
export const estimateService = new EstimateService(
  config,
  repliersListings,
  repliersListings,
  repliersEstimate,
  userService,
)
export const statsService = new StatsService(repliersListings, {
  communities: communitiesData,
  revComunities,
})
export const autosuggestService = new AutosuggestService(
  mapboxService,
  repliersService,
  googleService,
  config,
)
export const syncService = new SyncService()
const syncRepo = new SyncRepository()
const peopleSyncRepo = new PeopleSyncRepository()
export const agentService = new AgentService(
  repliersClients,
  repliersEstimate,
  repliersMessages,
  bossService,
  syncRepo,
  peopleSyncRepo,
  syncService,
  config,
)
export const schoolsLookupService = new SchoolsLookupService(repliersService)
// Kick off background population of the school zone regional cache.
// Non-blocking — searches fall back to windowed search until warm.
schoolsLookupService.warmRegionalCache()
export const repliersLocationsService = new RepliersLocationsService()
export const searchesService = new SearchesService(repliersSearches, config)
export const adminSettingsService = new AdminSettingsService(logger, config)
export const mlsSubdivisionCurationService = new MlsSubdivisionCurationService(
  logger,
  config,
  adminSettingsService,
)
export const adminService = new AdminService(bossService, repliersAgents)
export const seoMetaTemplatesService = new SeoMetaTemplatesService(repliersService)
export const aiContentService = new AIContentService()

// ─── Blocklist / OTP ──────────────────────────────────────────────────────────
const blocklistRepository = new BlocklistRepository(blocklist)
const aclRepository = new AclRepository()
const codegen = new Codegen()
export const trafficSourceService = new TrafficSourceService(logger, config)

// ─── Events collection ────────────────────────────────────────────────────────
export const eventsCollectionService = new EventsCollectionService(
  bossService,
  userService,
  config,
)
export const baseEventCollectionSelector = new BaseEventCollectionSelector(
  repliersService,
  repliersAgents,
  bossService,
  config,
)
export const selectClientRegistrationParams = new SelectClientRegistrationParams(
  repliersService,
  repliersAgents,
  bossService,
  config,
)
const selectScheduleEstimateNoteParams = new SelectScheduleEstimateNoteParams(baseEventCollectionSelector)

// ─── Contact ──────────────────────────────────────────────────────────────────
export const contactService = new ContactService(
  config,
  repliersService,
  selectScheduleEstimateNoteParams,
  eventsCollectionService,
  baseEventCollectionSelector,
  smtpService,
)

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authService = new AuthService(
  logger,
  config,
  {
    private: jwtKeys.private,
    public: Buffer.from(jwtKeys.public, 'utf8'),
  },
  otpStore,
  repliersClients,
  repliersMessages,
  blocklistRepository,
  codegen,
  eventsCollectionService,
  aclRepository,
  selectClientRegistrationParams,
  trafficSourceService,
)

const oauthGoogleAdapter = new OAuthGoogleAdapter(config)
const oauthFacebookAdapter = new OAuthFacebookAdapter(config)
export const oauthService = new OAuthService(
  logger,
  config,
  repliersClients,
  repliersAgents,
  authService,
  eventsCollectionService,
  bossService,
  selectClientRegistrationParams,
  trafficSourceService,
  oauthGoogleAdapter,
  oauthFacebookAdapter,
)

export const magicLinkService = new MagicLinkService(logger)
export const repliersClientsService = new RepliersClientsService(logger, repliersClients)

// ─── VTour ────────────────────────────────────────────────────────────────────
const vtourRepository = new VtourRepository()
export const vtourService = new VtourService(vtourRepository)

// ─── Webhooks ─────────────────────────────────────────────────────────────────
export const bossWebhooksService = new BossWebhooksService(logger, config)
export const listingAlertsService = new ListingAlertsService(
  logger,
  config,
  sendgridService,
  repliersClients,
)

export const crmSavedSearchEmailService = new CrmSavedSearchEmailService(
  logger,
  config,
  sendgridService,
  magicLinkService,
  searchesService,
)

export const crmSavedSearchBatchService = new CrmSavedSearchBatchService(
  logger,
  config,
  listingsService,
  sendgridService,
  magicLinkService,
)

export const siteSavedSearchDigestService = new SiteSavedSearchDigestService(
  logger,
  config,
  listingsService,
  sendgridService,
  magicLinkService,
  new ExactSearchService(listingsService, schoolsLookupService),
)

// ─── Bulk page generation ─────────────────────────────────────────────────────
const contentPagesRepository = new ContentPagesRepository()
export const bulkPageGenerationService = new BulkPageGenerationService(
  contentPagesRepository,
  aiContentService,
  repliersLocationsService,
)

// ─── Elasticsearch ────────────────────────────────────────────────────────────
export const elasticsearchListingsService = new ElasticsearchListingsService(
  getElasticsearchClient()
)
export const elasticsearchSeoPagesService = new ElasticsearchSeoPagesService(
  getElasticsearchClient(),
)

// Export repliersListings for direct use in cron (bypasses validation layer)
export { repliersListings }
