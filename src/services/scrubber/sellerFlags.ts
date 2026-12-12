/**
 * Item 45 — seller-controlled MLS display flags (rules 20.2.3 / 20.2.8 / 21.6).
 *
 * Repliers `permissions.*` does not always mirror the RESO raw Y/N fields, so
 * we read both. Delayed Marketing may appear on the listing broker's own site;
 * internet-display opt-out and AVM suppression apply to every public IDX surface.
 */

import { RplYesNo } from '../../types/repliers.js'
import { isOwnListing } from './soldGate.js'

export const SELLER_FLAG_RAW_FIELDS = [
  'raw.DelayedMarketingYN',
  'raw.InternetEntireListingDisplayYN',
  'raw.InternetAddressDisplayYN',
  'raw.InternetAutomatedValuationDisplayYN',
] as const

type FlagSource = {
  permissions?: {
    displayInternetEntireListing?: string
    displayAddressOnInternet?: string
    displayPublic?: string
  } | null
  raw?: Record<string, unknown> | null
  mlsExtras?: Record<string, string> | null
  estimate?: unknown
  agents?: unknown
  [key: string]: unknown
}

function ynFalse(value: unknown): boolean {
  if (value === false || value === 0) return true
  if (typeof value !== 'string') return false
  const s = value.trim().toLowerCase()
  return s === 'n' || s === 'no' || s === 'false' || s === '0'
}

function ynTrue(value: unknown): boolean {
  if (value === true || value === 1) return true
  if (typeof value !== 'string') return false
  const s = value.trim().toLowerCase()
  return s === 'y' || s === 'yes' || s === 'true' || s === '1'
}

function readFlag(listing: FlagSource, key: string): unknown {
  const fromExtras = listing.mlsExtras?.[key]
  if (fromExtras !== undefined && fromExtras !== null && fromExtras !== '') {
    return fromExtras
  }
  return listing.raw?.[key]
}

/** Seller opted the listing out of all internet display (InternetEntireListingDisplayYN). */
export function isInternetDisplayOptedOut(
  listing: FlagSource | null | undefined
): boolean {
  if (!listing) return false
  if (listing.permissions?.displayInternetEntireListing === RplYesNo.N) {
    return true
  }
  return ynFalse(readFlag(listing, 'InternetEntireListingDisplayYN'))
}

/**
 * Coming Soon / DMEL — withhold from IDX except the listing broker's own site.
 */
export function isDelayedMarketingWithheld(
  listing: FlagSource | null | undefined,
  opts: { allowOwn?: boolean } = {}
): boolean {
  if (!listing) return false
  if (!ynTrue(readFlag(listing, 'DelayedMarketingYN'))) return false
  if (opts.allowOwn !== false && isOwnListing(listing as any)) return false
  return true
}

/** Seller asked that AVMs / automated estimates be hidden for this listing. */
export function isAvmSuppressed(
  listing: FlagSource | null | undefined
): boolean {
  if (!listing) return false
  return ynFalse(readFlag(listing, 'InternetAutomatedValuationDisplayYN'))
}

/** True when the listing must not appear on this public IDX site. */
export function isIdxWithheld(
  listing: FlagSource | null | undefined
): boolean {
  return (
    isInternetDisplayOptedOut(listing) ||
    isDelayedMarketingWithheld(listing, { allowOwn: true })
  )
}

/**
 * Sync permissions from RESO raw, strip AVM when suppressed.
 * Call while `raw` is still present (before scrubListingRaw drops it).
 */
export function applySellerFlagsToListing<T extends FlagSource>(listing: T): T {
  if (!listing.permissions) {
    listing.permissions = {}
  }
  const perms = listing.permissions

  if (ynFalse(readFlag(listing, 'InternetEntireListingDisplayYN'))) {
    perms.displayInternetEntireListing = RplYesNo.N
  }
  if (ynFalse(readFlag(listing, 'InternetAddressDisplayYN'))) {
    perms.displayAddressOnInternet = RplYesNo.N
  }

  if (isAvmSuppressed(listing) && 'estimate' in listing) {
    delete (listing as { estimate?: unknown }).estimate
  }

  return listing
}

/** Drop IDX-withheld rows from search / similar arrays (guests + public IDX). */
export function filterIdxWithheldListings<T extends FlagSource>(
  listings: T[]
): T[] {
  return listings.filter((listing) => !isIdxWithheld(listing))
}
