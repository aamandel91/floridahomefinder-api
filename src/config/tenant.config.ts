/**
 * BACKEND TENANT CONFIG SELECTOR — mirrors the frontend tenant brand fields.
 *
 * Backend needs brand identity (team name, leader, years experience,
 * brokerage, site name) for AI prompt context, plus contact & repliers infra
 * used by listing-alerts plumbing (SendGrid sender, inbound reply domain,
 * default Repliers agent). Per-brand values live in
 * backend/src/config/tenants/<brand>.ts; this file defines the shape and
 * selects the active brand at startup based on APP_TENANT.
 *
 * The backend cannot read NEXT_PUBLIC_* (those are frontend build-time vars),
 * so it uses APP_TENANT with the same accepted values and default as the
 * frontend's NEXT_PUBLIC_TENANT.
 *
 * Accepted APP_TENANT values:
 *   countryclub  (default — used when unset or unrecognized)
 *   floridahomefinder
 *
 * Optional SITE_URL overrides brand.siteUrl (digest / magic-link links).
 * Example: SITE_URL=https://florida-homes-frontend.vercel.app
 *
 * To customize a brand: edit backend/src/config/tenants/<brand>.ts AND the
 * matching frontend src/configs/tenants/<brand>.ts (until a shared workspace
 * exists, the backend mirrors brand fields).
 */

import { tenant as floridahomefinder } from './tenants/floridahomefinder.js'
import { tenant as countryclub } from './tenants/countryclub.js'

export interface BackendTenantBrand {
  siteName: string
  teamName: string
  leaderName: string
  leaderYearsExperience: number
  brokerage: string
  brokerageLuxury: string
  domain: string
  domainDisplay: string
  siteUrl: string
}

export interface BackendTenantContact {
  notificationsEmail: string
  inboundReplyDomain: string
  fallbackAgentEmail: string
  /** Postal address in every marketing email footer (CAN-SPAM). */
  postalAddress?: string
}

export interface BackendTenantRepliers {
  /**
   * Default Repliers Agent ID used when provisioning new clients on signup.
   *
   * If you don't yet have a Repliers Agent ID, create one via POST /agents
   * (e.g. with the Repliers MCP tool), then set REPLIERS_AGENT_ID. The agent
   * record represents the team; clients are assigned to it. With agentId=0
   * RepliersClientsService.provisionForUser logs a warning and skips
   * provisioning so signup still succeeds; backfill later.
   */
  agentId: number
  baseUrl: string
  csrUrl: string
}

/**
 * Backend mirror of the frontend SiteScope (T31).
 * Used by listing webhooks, feed filtering, and admin page-generation tools
 * to respect the tenant's inventory and page-type boundaries.
 */
export interface BackendSiteScope {
  /**
   * Controls which incoming Repliers listings are stored and surfaced.
   * 'club-communities-only' — only properties in the 734 club communities
   * 'all'                   — all South-Florida inventory
   */
  listingFilter: 'club-communities-only' | 'all'

  /**
   * Subtype slugs that are enabled for city-subtype page generation.
   * Admin tools and cron jobs skip subtypes absent from this list.
   */
  subTypes: string[]

  /**
   * Cross-domain partner — surfaced in admin tools and AI-content prompts
   * to avoid generating content that overlaps the partner's query ownership.
   */
  crossDomainPartner?: {
    name: string
    url: string
  }
}

export type CrmSite = 'FloridaHomeFinder' | 'SoldByMandelTeam' | 'MandelTeam'

export interface BackendTenantConfig {
  brand: BackendTenantBrand
  contact: BackendTenantContact
  repliers: BackendTenantRepliers
  siteScope: BackendSiteScope
  /** SureSend "site" custom-field value stamped on every lead. */
  crmSite: CrmSite
}

const TENANTS = {
  floridahomefinder,
  countryclub
} satisfies Record<string, BackendTenantConfig>

const DEFAULT_TENANT: keyof typeof TENANTS = 'countryclub'

const requested = process.env['APP_TENANT']

/** Key of the active tenant ('floridahomefinder' | 'countryclub'), the site label stored on records. */
export const tenantKey: keyof typeof TENANTS =
  requested && requested in TENANTS ? (requested as keyof typeof TENANTS) : DEFAULT_TENANT

// Unknown/unset values fall back to the default brand.
const selectedTenant: BackendTenantConfig =
  requested && requested in TENANTS
    ? TENANTS[requested as keyof typeof TENANTS]
    : TENANTS[DEFAULT_TENANT]

/** Public frontend origin for emails / magic links. Trailing slash stripped. */
function resolveSiteUrl(fallback: string): string {
  const fromEnv = process.env['SITE_URL']?.trim()
  if (!fromEnv) return fallback.replace(/\/$/, '')
  try {
    const url = new URL(fromEnv)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return fallback.replace(/\/$/, '')
    }
    return url.origin
  } catch {
    return fallback.replace(/\/$/, '')
  }
}

export const tenant: BackendTenantConfig = {
  ...selectedTenant,
  brand: {
    ...selectedTenant.brand,
    siteUrl: resolveSiteUrl(selectedTenant.brand.siteUrl),
  },
}
