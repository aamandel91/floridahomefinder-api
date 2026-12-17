import { tenantKey } from '../config/tenant.config.js'

/**
 * Site labels on MCP answers (shared-backend plan, 2026-12-17): the tenant
 * key, 'floridahomefinder' or 'countryclub', as a plain string so a future
 * niche site just adds a key. Records saved before labels existed have none:
 * they are FloridaHomeFinder's.
 *
 * Every MCP tool takes its site from here (not tenant.brand directly) so it
 * can switch to a per-request site later.
 */
export const DEFAULT_SITE = 'floridahomefinder'

/** The site this server answers for. */
export function serverSite(): string {
  return tenantKey
}

/** A stored record's site label; missing means FloridaHomeFinder. */
export function siteOf(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SITE
}
