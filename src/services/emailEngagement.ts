import mongoose from 'mongoose'

import { listingsService } from './instances.js'
import { dayKeyET } from './repeatView.js'
import {
  signEngagementToken,
  verifyEngagementToken,
  type EngagementTokenPayload,
} from '../lib/emailEngagementToken.js'
import { logger } from './instances.js'
import type { LeadActivity } from './leadActivity.js'

/**
 * Lead-engagement tracking for every listing email we send (site digests,
 * CRM batch drips, CRM welcome emails, Repliers listing alerts).
 *
 * - Clicks: listing hrefs carry utm_medium=email plus a signed `le` token.
 *   When the lead lands, the site calls POST /api/email-engagement/click and
 *   we record the click event against the SureSend person — identified by
 *   email, no login required.
 * - Opens: each HTML body gets a 1px pixel, GET /api/email-engagement/open/<token>.
 *   Informational only; deduped to one open event per recipient/campaign/day
 *   (mail clients re-fetch pixels aggressively).
 */

export const ENGAGEMENT_LOG_COLLECTION = 'email_engagement_log'
/** 1x1 transparent GIF. */
export const PIXEL_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
)

type EngagementInput = { email: string; campaign?: string }

function engagementLogCollection(): mongoose.mongo.Collection {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection(ENGAGEMENT_LOG_COLLECTION)
}

let indexesEnsured = false

async function ensureEngagementLogIndexes(): Promise<void> {
  if (indexesEnsured) return
  await engagementLogCollection().createIndex(
    { kind: 1, email: 1, campaign: 1, day: 1 },
    { unique: true },
  )
  await engagementLogCollection().createIndex(
    { createdAt: 1 },
    { expireAfterSeconds: 30 * 24 * 60 * 60 },
  )
  indexesEnsured = true
}

// ── Outbound helpers (used by the email builders) ───────────────────────────

/** Append engagement params (utm_medium=email + signed lead token) to a listing URL. */
export function trackedListingUrl(
  baseUrl: string,
  input: EngagementInput & { mlsNumber?: string },
): string {
  const token = signEngagementToken({ ...input, purpose: 'click' })
  const joiner = baseUrl.includes('?') ? '&' : '?'
  const params = new URLSearchParams({ utm_medium: 'email', le: token })
  if (input.campaign) params.set('utm_campaign', input.campaign)
  return `${baseUrl}${joiner}${params.toString()}`
}

/**
 * A listing link on a site that can't read the `le` token (FloridaCountryClubHomes):
 * the click goes through this backend's /click/:token, which records it and
 * redirects to `target`.
 */
export function redirectClickUrl(
  siteUrl: string,
  input: EngagementInput & { mlsNumber?: string },
  target: string,
): string {
  const token = signEngagementToken({ ...input, purpose: 'click' })
  return `${siteUrl}/backend/email-engagement/click/${encodeURIComponent(token)}?to=${encodeURIComponent(target)}`
}

/** Only these hosts may be a click redirect target (no open redirect). */
export function isAllowedClickTarget(target: string, allowedDomains: string[]): boolean {
  try {
    const url = new URL(target)
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase()
    return allowedDomains.some((d) => host === d || host === `www.${d}`)
  } catch {
    return false
  }
}

/** Relative URL for the open pixel (serve same-origin through the site rewrite). */
export function openPixelPath(input: EngagementInput): string {
  const token = signEngagementToken({ ...input, purpose: 'open' })
  return `/backend/email-engagement/open/${encodeURIComponent(token)}`
}

/** HTML img tag for the open pixel. */
export function openPixelTag(siteUrl: string, input: EngagementInput): string {
  const src = `${siteUrl}${openPixelPath(input)}`
  return `<img src="${src}" width="1" height="1" alt="" style="display:none;border:0;width:1px;height:1px" />`
}

// ── Activity builders ───────────────────────────────────────────────────────

export function buildEmailClickActivity(input: {
  email: string
  mlsNumber?: string
  campaign?: string
  landingUrl?: string
  property?: { mlsNumber: string; address?: string; price?: number; url?: string }
}): LeadActivity {
  const mls = input.property?.mlsNumber ?? input.mlsNumber
  return {
    email: input.email,
    eventType: 'email_click',
    ruusterEvent: 'lead.email_click',
    ...(mls
      ? {
          property: {
            mlsNumber: mls,
            ...(input.property?.address ? { address: input.property.address } : {}),
            ...(input.property?.price ? { price: input.property.price } : {}),
            url: input.property?.url,
          },
        }
      : {}),
    metadata: {
      medium: 'email',
      ...(input.campaign ? { campaign: input.campaign } : {}),
      ...(input.landingUrl ? { landingUrl: input.landingUrl } : {}),
    },
  }
}

export function buildEmailOpenActivity(input: EngagementInput): LeadActivity {
  return {
    email: input.email,
    eventType: 'email_open',
    ruusterEvent: 'lead.email_open',
    metadata: {
      medium: 'email',
      ...(input.campaign ? { campaign: input.campaign } : {}),
    },
  }
}

// ── Inbound recorders ───────────────────────────────────────────────────────

/** Best-effort listing enrichment; undefined fields when unavailable. */
async function enrichListing(mlsNumber?: string): Promise<
  | { mlsNumber: string; address?: string; price?: number }
  | undefined
> {
  if (!mlsNumber) return undefined
  try {
    const result = await listingsService.single({
      mlsNumber,
    } as Parameters<typeof listingsService.single>[0])
    const anyListing = result as unknown as Record<string, unknown>
    const addr = anyListing['address'] as Record<string, unknown> | undefined
    const street = [addr?.['streetNumber'], addr?.['streetName'], addr?.['streetSuffix']]
      .filter(Boolean)
      .join(' ')
    const city = addr?.['city'] ? String(addr['city']) : ''
    const pretty = [street, city].filter(Boolean).join(', ')
    const listPrice = Number(anyListing['listPrice'])
    return {
      mlsNumber: String(anyListing['mlsNumber'] ?? mlsNumber),
      ...(pretty ? { address: pretty } : {}),
      ...(Number.isFinite(listPrice) && listPrice > 0 ? { price: listPrice } : {}),
    }
  } catch {
    return undefined
  }
}

/**
 * Record an email click. Returns the verified payload, or null when the token
 * is invalid/expired (caller should still respond OK — the lead just isn't
 * identified).
 */
export async function resolveClickToken(
  token: string,
): Promise<EngagementTokenPayload | null> {
  return verifyEngagementToken(token, 'click')
}

export async function buildClickActivityFromToken(
  token: string,
  landingUrl?: string,
): Promise<LeadActivity | null> {
  const payload = await resolveClickToken(token)
  if (!payload) return null
  const property = await enrichListing(payload.mlsNumber)
  return buildEmailClickActivity({
    email: payload.email,
    mlsNumber: payload.mlsNumber,
    campaign: payload.campaign,
    landingUrl,
    property,
  })
}

/**
 * Record an email open. Deduped to one open event per recipient/campaign/
 * Eastern day — returns true only when the open is fresh (event should fire).
 */
export async function claimEmailOpen(
  token: string,
): Promise<{ activity: LeadActivity; fresh: boolean } | null> {
  const payload = verifyEngagementToken(token, 'open')
  if (!payload) return null

  await ensureEngagementLogIndexes()
  const day = dayKeyET()
  try {
    await engagementLogCollection().insertOne({
      kind: 'open',
      email: payload.email,
      campaign: payload.campaign ?? '',
      day,
      createdAt: new Date(),
    })
  } catch (err: unknown) {
    // Duplicate key → already recorded today; not an error.
    if ((err as { code?: number }).code === 11000) {
      return { activity: buildEmailOpenActivity(payload), fresh: false }
    }
    throw err
  }

  return { activity: buildEmailOpenActivity(payload), fresh: true }
}

export const emailEngagementInternals = {
  resetIndexesForTest(): void {
    indexesEnsured = false
  },
}

export function logEngagement(
  message: string,
  data: Record<string, unknown>,
): void {
  logger.info({ data }, message)
}
