/**
 * Sold-listing utilities + inquiry pagination helpers.
 *
 * The sold advertising gate was removed (Sep 2026): MLS rules permit showing
 * sold listings and sold prices to all visitors, signed-in or not. We never
 * claim we sold a home another broker sold — that is enforced elsewhere
 * (copy / attribution), not by hiding competitor solds.
 *
 * What remains:
 *   - isSoldListing / isOwnListing — status + brokerage detection
 *   - Inquiry pagination caps (MLS Rule 21.19) — still apply to sold searches
 *   - Passthrough stubs kept so call sites compile during the unwind
 */

import { RplStandardStatus, RplStatus } from '../../types/repliers.js'
import { tenant } from '../../config/tenant.config.js'

export const SOLD_INQUIRY_MAX_RESULTS = 500
export const CURRENT_INQUIRY_MAX_RESULTS = 2500

/** @deprecated Gate removed — magic values unused. Kept for test/import stability. */
export const SOLD_SCRUB_STRING = '!scrubbed!'
export const SOLD_SCRUB_NUMBER = 0
export const SOLD_SCRUB_DATE = '1900-06-21T01:39:00.000Z'

type AgentLike = { agentId?: string | number | null }
type ListingLike = {
  status?: string
  standardStatus?: string
  lastStatus?: string
  soldPrice?: unknown
  soldDate?: unknown
  listPrice?: unknown
  images?: unknown
  imagesScore?: unknown
  photoCount?: unknown
  address?: Record<string, unknown> | null
  map?: Record<string, unknown> | null
  agents?: AgentLike[] | null
  office?: { brokerageName?: string } | null
  comparables?: ListingLike[] | null
  history?: ListingLike[] | null
  soldRequiresRegistration?: boolean
  soldOwnershipRestricted?: boolean
  [key: string]: unknown
}

let cachedOwnAgentIds: Set<string> | null = null

/**
 * Agent IDs that identify "our" side of a transaction.
 * Configure via OWN_LISTING_AGENT_IDS (comma-separated) and/or REPLIERS_AGENT_ID.
 */
export function getOwnAgentIds(): Set<string> {
  if (cachedOwnAgentIds) return cachedOwnAgentIds
  const ids = new Set<string>()
  const fromEnv = (process.env['OWN_LISTING_AGENT_IDS'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const id of fromEnv) ids.add(id)
  const tenantAgentId = tenant.repliers.agentId
  if (tenantAgentId && tenantAgentId > 0) ids.add(String(tenantAgentId))
  cachedOwnAgentIds = ids
  return ids
}

/** Test helper — clears the memoized allowlist. */
export function resetOwnAgentIdsCache(): void {
  cachedOwnAgentIds = null
}

export function isRegisteredForSold(
  user: Record<string, unknown> | null | undefined
): boolean {
  if (!user || typeof user !== 'object') return false
  return true
}

export function isSoldListing(listing: ListingLike | null | undefined): boolean {
  if (!listing) return false
  if (listing.standardStatus === RplStandardStatus.Closed) return true
  if (listing.standardStatus === 'Closed') return true
  const last = listing.lastStatus
  if (last === 'Sld' || last === 'Lsd') return true
  if (
    listing.status === RplStatus.U &&
    (listing.soldDate || listing.soldPrice)
  ) {
    return true
  }
  return false
}

export function isOwnListing(listing: ListingLike | null | undefined): boolean {
  if (!listing) return false
  const ownIds = getOwnAgentIds()
  if (!ownIds.size) return false
  const agents = listing.agents
  if (!Array.isArray(agents) || agents.length === 0) return false
  return agents.some((a) => {
    if (a?.agentId === null || a?.agentId === undefined) return false
    return ownIds.has(String(a.agentId))
  })
}

/** @deprecated Gate removed — returns listing unchanged. */
export function stripSoldAdvertising<T extends ListingLike>(listing: T): T {
  delete listing.soldOwnershipRestricted
  return listing
}

/** @deprecated Gate removed — returns listing unchanged. */
export function stripSoldPrice<T extends ListingLike>(listing: T): T {
  delete listing.soldRequiresRegistration
  return listing
}

/** @deprecated Gate removed — returns item unchanged. */
export function applySoldPriceGateToHistory<T extends ListingLike>(
  item: T,
  _registered: boolean
): T {
  delete item.soldRequiresRegistration
  return item
}

/** @deprecated Gate removed — returns listing unchanged. */
export function applySoldGateToListing<T extends ListingLike>(
  listing: T,
  _registered: boolean
): T {
  delete listing.soldOwnershipRestricted
  delete listing.soldRequiresRegistration
  return listing
}

export function isSoldSearchQuery(params: {
  standardStatus?: string | string[]
  status?: string | string[]
  lastStatus?: string | string[]
  sortBy?: string
  minSoldDate?: unknown
  maxSoldDate?: unknown
  minClosedDate?: unknown
  maxClosedDate?: unknown
}): boolean {
  const statuses = ([] as string[]).concat(params.standardStatus as any).filter(Boolean)
  if (statuses.some((s) => s === 'Closed' || s === RplStandardStatus.Closed)) {
    return true
  }
  const last = ([] as string[]).concat(params.lastStatus as any).filter(Boolean)
  if (last.some((s) => s === 'Sld' || s === 'Lsd')) return true
  if (params.minSoldDate || params.maxSoldDate) return true
  if (params.minClosedDate || params.maxClosedDate) return true
  if (
    typeof params.sortBy === 'string' &&
    (params.sortBy.startsWith('soldPrice') || params.sortBy.startsWith('soldDate'))
  ) {
    return true
  }
  return false
}

/**
 * Clamp a sold search so pageNum × pageSize never exceeds 500 results total.
 * Returns null when the requested page is entirely past the cap (caller → 400).
 */
export function clampSoldInquiryPagination(params: {
  pageNum?: number
  resultsPerPage?: number
}): { pageNum: number; resultsPerPage: number } | null {
  const pageNum = Math.max(1, Number(params.pageNum) || 1)
  let resultsPerPage = Math.max(1, Number(params.resultsPerPage) || 48)
  resultsPerPage = Math.min(resultsPerPage, SOLD_INQUIRY_MAX_RESULTS)

  const offset = (pageNum - 1) * resultsPerPage
  if (offset >= SOLD_INQUIRY_MAX_RESULTS) return null

  const remaining = SOLD_INQUIRY_MAX_RESULTS - offset
  return {
    pageNum,
    resultsPerPage: Math.min(resultsPerPage, remaining),
  }
}

export function getInquiryMaxResults(params: Parameters<typeof isSoldSearchQuery>[0]): number {
  return isSoldSearchQuery(params)
    ? SOLD_INQUIRY_MAX_RESULTS
    : CURRENT_INQUIRY_MAX_RESULTS
}

/** Clamp any listing inquiry to the MLS total-result limit. */
export function clampInquiryPagination(
  params: {
    pageNum?: number
    resultsPerPage?: number
  },
  maxResults: number,
): { pageNum: number; resultsPerPage: number } | null {
  const pageNum = Math.max(1, Number(params.pageNum) || 1)
  let resultsPerPage = Math.max(1, Number(params.resultsPerPage) || 48)
  resultsPerPage = Math.min(resultsPerPage, maxResults)
  const offset = (pageNum - 1) * resultsPerPage
  if (offset >= maxResults) return null
  return {
    pageNum,
    resultsPerPage: Math.min(resultsPerPage, maxResults - offset),
  }
}

export function capInquiryResponse<T extends {
  count?: number
  numPages?: number
  pageSize?: number
}>(
  result: T,
  maxResults: number,
): T {
  const pageSize = Math.max(1, Number(result.pageSize) || 48)
  // Rule 15: the aggregate total stays visible. Rule 21.19 only limits how
  // many listing records one inquiry may page through.
  return {
    ...result,
    numPages: Math.min(
      Number(result.numPages) || 0,
      Math.ceil(maxResults / pageSize),
    ),
  }
}

/**
 * Formerly dropped another participant's sold cards for guests.
 * Gate removed — all sold listings pass through.
 */
export function filterGuestSoldListings<T extends ListingLike>(
  listings: T[] | null | undefined,
  _registered: boolean
): { listings: T[]; soldRequiresRegistration: boolean; removed: number } {
  return {
    listings: listings || [],
    soldRequiresRegistration: false,
    removed: 0,
  }
}
