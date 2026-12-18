import { Router } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { requireSiteOrigin } from '../middleware/rateLimit.js'
import { blockSpamCountries, contactFormRateLimit } from '../middleware/spamGuard.js'
import authRouter from './auth.js'
import blogsRouter from './blogs.js'
import adminRouter from './admin.js'
import adminMediaRouter from './adminMedia.js'
import adminToolsRouter from './adminTools.js'
import leadIntelligenceRouter from './leadIntelligence.js'
import seoHealthRouter, { seoHealthGoogleCallback } from './seoHealth.js'
import leadEventsFeedRouter from './leadEventsFeed.js'
import listingsRouter from './listings.js'
import favoritesRouter from './favorites.js'
import searchesRouter from './searches.js'
import userRouter from './user.js'
import estimateRouter from './estimate.js'
import homeValueRouter, { homeValueAdminRouter } from './homeValue.js'
import cmaReportsRouter, { cmaAdminRouter } from './cmaReports.js'
import marketReportsRouter, {
  comparisonPublicRouter,
  marketReportsAdminRouter,
  marketComparisonsAdminRouter,
} from './marketReports.js'
import statsRouter from './stats.js'
import vtourRouter from './vtour.js'
import agentRouter from './agent.js'
import smsAlertsRouter from './smsAlerts.js'
import webhooksRouter from './webhooks/index.js'
import organizationRouter from './organization.js'
import leadsRouter from './leads.js'
import contentPagesRouter from './contentPages.js'
import navigationRouter from './navigation.js'
import aiContentRouter from './aiContent.js'
import placesRouter from './places.js'
import contactRouter from './contact.js'
import autosuggestRouter from './autosuggest.js'
import searchWithSchoolsRouter from './searchWithSchools.js'
import seoMetaTemplatesRouter from './seoMetaTemplates.js'
import nichesRouter from './niches.js'
import leadTagRulesRouter from './leadTagRules.js'
import neighborhoodPagesRouter from './neighborhoodPages.js'
import schoolZonesRouter from './schoolZones.js'
import zipsRouter from './zips.js'
import relatedBlogPostsRouter from './relatedBlogPosts.js'
import areasRouter from './areas.js'
import citiesAdminRouter from './citiesAdmin.js'
import cityPagesAdminRouter from './cityPagesAdmin.js'
import cityTypePagesAdminRouter from './cityTypePagesAdmin.js'
import areaPagesAdminRouter from './areaPagesAdmin.js'
import { sitePagesAdminRouter, sitePagesPublicRouter } from './sitePages.js'
import cityHierarchyRouter from './cityHierarchy.js'
import clubsRouter from './clubs.js'
import citiesRouter from './cities.js'
import analyticsRouter from './analytics.js'
import searchRouter from './search.js'
import cronRouter from './cron.js'
import ppcFeedsRouter from './ppcFeeds.js'
import publicSettingsRouter from './publicSettings.js'
import unsubscribeRouter from './unsubscribe.js'
import communitiesRouter from './communities.js'
import walkScoresRouter from './walkScores.js'
import googleReviewsRouter from './googleReviews.js'
import zillowReviewsRouter from './zillowReviews.js'
import exactSearchRouter from './exactSearch.js'
import suresendRouter from './suresend.js'
import emailEngagementRouter from './emailEngagement.js'
import savedSearchAlertsRouter from './savedSearchAlerts.js'
import pushRouter from './push.js'
import teamRouter from './team.js'
import aiAssistantRouter from './aiAssistant.js'
import mcpRouter from './mcp.js'
import seoPagesRouter from './seoPages.js'
import siteCoBuyersRouter from './siteCoBuyers.js'
import browseRouter from './browse.js'
import agentSearchesRouter from './agentSearches.js'
import agentToolsRouter from './agentTools.js'

const router = Router()

// Before /auth so its routes win over /auth/site-favorites/:mlsNumber.
router.use('/auth/site-favorites/co-buyers', siteCoBuyersRouter)
router.use('/auth', authRouter)
router.use('/blogs', blogsRouter)
router.use('/admin', requireAdminApi, adminRouter)
router.use('/admin', requireAdminApi, adminMediaRouter)
router.use('/admin', requireAdminApi, adminToolsRouter)
router.use('/admin', requireAdminApi, leadIntelligenceRouter)
router.use('/admin', requireAdminApi, seoHealthRouter)
router.use(seoHealthGoogleCallback)
router.use('/lead-events', leadEventsFeedRouter)
router.use('/admin/home-value', requireAdminApi, homeValueAdminRouter)
router.use('/admin/cma', requireAdminApi, cmaAdminRouter)
router.use('/admin/market-reports', requireAdminApi, marketReportsAdminRouter)
router.use('/admin/market-comparisons', requireAdminApi, marketComparisonsAdminRouter)
router.use('/listings', listingsRouter)
router.use('/browse', browseRouter)
router.use('/agent-searches', agentSearchesRouter)
router.use('/agent-tools', agentToolsRouter)
router.use('/ai-assistant', aiAssistantRouter)
router.use('/favorites', favoritesRouter)
router.use('/searches', searchesRouter)
router.use('/user', userRouter)
router.use('/estimate', estimateRouter)
router.use('/home-value', homeValueRouter)
router.use('/cma/reports', cmaReportsRouter)
router.use('/market-reports', marketReportsRouter)
router.use('/market-comparisons', comparisonPublicRouter)
router.use('/stats', statsRouter)
router.use('/vtour', vtourRouter)
router.use('/agent', agentRouter)
router.use('/webhooks', webhooksRouter)
router.use('/organization', organizationRouter)
router.use('/leads', requireAdminApi, leadsRouter)
router.use('/content-pages', contentPagesRouter)
router.use('/navigation', navigationRouter)
router.use('/ai-content', aiContentRouter)
router.use('/places', placesRouter)
router.use(
  '/contact',
  blockSpamCountries((req, res) => {
    res.json(req.path === '/estimate-lead' ? { id: '0' } : 'OK')
  }),
  contactFormRateLimit,
  contactRouter,
)
router.use('/autosuggest', autosuggestRouter)
router.use('/search', requireSiteOrigin, exactSearchRouter)
router.use('/searches-with-schools', requireSiteOrigin, searchWithSchoolsRouter)
// Alias matching the frontend client path (APISearch.searchWithSchools).
router.use('/search', requireSiteOrigin, searchWithSchoolsRouter)
router.use('/seo-meta-templates', seoMetaTemplatesRouter)
router.use('/niches', nichesRouter)
router.use('/neighborhood-pages', neighborhoodPagesRouter)
router.use('/school-zones', schoolZonesRouter)
router.use('/zips', zipsRouter)
router.use('/related-blog-posts', relatedBlogPostsRouter)
router.use('/areas', areasRouter)
// Admin-managed cities live under /cities-admin so they cannot shadow the
// MLS page-data router (/cities) used by the public city pages.
router.use('/cities-admin', citiesAdminRouter)
// Admin > Cities on FHF: settings layered on the MLS city pages.
router.use('/city-pages-admin', requireAdminApi, cityPagesAdminRouter)
router.use('/city-type-pages-admin', requireAdminApi, cityTypePagesAdminRouter)
router.use('/area-pages-admin', requireAdminApi, areaPagesAdminRouter)
// Content pages (/mortgage ...) and Admin > Content Pages.
router.use('/site-pages', sitePagesPublicRouter)
router.use('/site-pages-admin', requireAdminApi, sitePagesAdminRouter)
router.use('/clubs', clubsRouter)
router.use('/seo-pages', seoPagesRouter)
// Hierarchy endpoints under /cities (by-slug, :id/clubs). Mounted before the
// MLS router so /cities/by-slug/:slug is not swallowed by /cities/:id-style
// routes; the MLS router only owns /, /by-county, /sitemap, /page-data/*.
router.use('/cities', cityHierarchyRouter)
router.use('/cities', citiesRouter)
router.use('/analytics', analyticsRouter)
router.use('/search', requireSiteOrigin, searchRouter)
router.use('/cron', cronRouter)
router.use('/ppc-feeds', ppcFeedsRouter)
router.use('/public-settings', publicSettingsRouter)
router.use('/unsubscribe', unsubscribeRouter)
router.use('/communities', communitiesRouter)
router.use('/walk-scores', walkScoresRouter)
router.use('/google-reviews', googleReviewsRouter)
router.use('/zillow-reviews', zillowReviewsRouter)
router.use('/suresend', suresendRouter)
router.use('/lead-tag-rules', leadTagRulesRouter)
router.use('/email-engagement', emailEngagementRouter)
router.use('/saved-search-alerts', savedSearchAlertsRouter)
router.use('/push', pushRouter)
router.use('/sms-alerts', smsAlertsRouter)
router.use('/team', teamRouter)
// MCP (Model Context Protocol) — API-key auth handled inside the router.
router.use('/mcp', mcpRouter)

export default router
