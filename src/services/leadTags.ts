import { LeadTagStateModel } from '../models/LeadTagState.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { logger } from './instances.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import {
  DAY_MS,
  countDistinctListingsInZipSince,
  countViewsSince,
  hasViewsInZipBefore,
  listingsViewedWithConditionSince,
} from './viewEvents.js'

/**
 * Zillow-parity rule tags — every tag is backed by our own recorded site
 * data (lead_view_events / favorites / logins). No predictions, no guessing.
 *
 * Rule tags (30-day expiry, refreshed on retrigger):
 *   - "Reengaged Buyer"      view or favorite after ≥14 days quiet
 *   - "Specific Home Interest"  same listing ≥10 views in 7 days (+ note)
 *   - "Browsing New Area"    ≥3 listings in a never-before-viewed zip in 60d (+ note)
 * Action tags (persistent):
 *   - "Viewing Rentals"      any rental listing view
 *   (Requested Home Value / Requested Financing ride the TAG_MAP in
 *    suresend.ts — they fire on form submissions, not view data.)
 *
 * "Apply each tag once": lead_tag_states enforces one doc per (email, tag).
 * Retriggers while active refresh the expiry but never duplicate notes.
 */

export const TAG_REENGAGED_BUYER = 'Reengaged Buyer'
export const TAG_SPECIFIC_HOME = 'Specific Home Interest'
export const TAG_BROWSING_NEW_AREA = 'Browsing New Area'
export const TAG_VIEWING_RENTALS = 'Viewing Rentals'
export const TAG_FIXER_UPPER_INVESTOR = 'Investor: Fixer-Upper Interest'

export const REENGAGED_QUIET_DAYS = 14
export const SPECIFIC_HOME_VIEW_THRESHOLD = 10
export const SPECIFIC_HOME_WINDOW_DAYS = 7
export const NEW_AREA_LISTING_THRESHOLD = 3
export const NEW_AREA_WINDOW_DAYS = 60
export const RULE_TAG_TTL_DAYS = 30
/** Repliers AI overall labels that read as "needs work" (Fair / Poor). */
export const FIXER_CONDITIONS = ['below average', 'poor'] as const
export const FIXER_LISTING_THRESHOLD = 3
export const FIXER_WINDOW_DAYS = 30

// ─── Pure predicates (unit-tested) ──────────────────────────────────────────

/** Quiet for `quietDays` full days before `now`. Never-engaged ≠ reengaged. */
export function isReengagement(
  previousActivityAt: Date | null | undefined,
  now: Date = new Date(),
  quietDays: number = REENGAGED_QUIET_DAYS,
): boolean {
  if (!previousActivityAt) return false
  return now.getTime() - previousActivityAt.getTime() >= quietDays * DAY_MS
}

export function specificHomeReached(
  viewsInWindow: number,
  threshold: number = SPECIFIC_HOME_VIEW_THRESHOLD,
): boolean {
  return viewsInWindow >= threshold
}

export function browsingNewAreaReached(
  distinctListingsInWindow: number,
  hadPriorViewsInZip: boolean,
  threshold: number = NEW_AREA_LISTING_THRESHOLD,
): boolean {
  return distinctListingsInWindow >= threshold && !hadPriorViewsInZip
}

// ─── Pure note builders (unit-tested) ───────────────────────────────────────

export function buildSpecificHomeNote(input: {
  where: string
  mlsNumber: string
  viewsInWindow: number
  windowDays?: number
}): { subject: string; body: string } {
  const windowDays = input.windowDays ?? SPECIFIC_HOME_WINDOW_DAYS
  return {
    subject: `Specific Home Interest — ${input.where}`,
    body: [
      `Viewed ${input.where} ${input.viewsInWindow} times in the last ${windowDays} days.`,
      `MLS#: ${input.mlsNumber}`,
    ].join('\n'),
  }
}

export function buildBrowsingNewAreaNote(input: {
  zip: string
  distinctListings: number
  windowDays?: number
}): { subject: string; body: string } {
  const windowDays = input.windowDays ?? NEW_AREA_WINDOW_DAYS
  return {
    subject: `Browsing New Area — zip ${input.zip}`,
    body: `Viewed ${input.distinctListings} different listings in zip code ${input.zip} in the last ${windowDays} days — a new area for this lead.`,
  }
}

export function isFixerCondition(condition: unknown): boolean {
  return typeof condition === 'string' && (FIXER_CONDITIONS as readonly string[]).includes(condition)
}

/** A saved search that asks for Fair / Poor homes (More Filters quality rows). */
export function isFixerSearch(filters: Record<string, unknown>): boolean {
  const mls = filters['mls'] as { quality?: Record<string, unknown> } | undefined
  const sources = [filters, mls?.quality || {}]
  return sources.some((src) =>
    Object.entries(src).some(([key, value]) => {
      if (!/Quality$/.test(key)) return false
      const list = Array.isArray(value) ? value : [value]
      return list.some(isFixerCondition)
    }),
  )
}

export function buildFixerUpperNote(input: {
  homes: Array<{ mlsNumber: string; label?: string }>
  windowDays?: number
  fromSearch?: string
}): { subject: string; body: string } {
  const windowDays = input.windowDays ?? FIXER_WINDOW_DAYS
  if (input.fromSearch) {
    return {
      subject: 'Investor: Fixer-Upper Interest — saved search',
      body: `Saved a search for homes rated Fair or Poor by AI photo scoring: "${input.fromSearch}".`,
    }
  }
  const lines = input.homes.slice(0, 10).map((h) => `- ${h.label || `MLS# ${h.mlsNumber}`} (MLS# ${h.mlsNumber})`)
  return {
    subject: `Investor: Fixer-Upper Interest — ${input.homes.length} homes needing work`,
    body: [
      `Viewed ${input.homes.length} different homes rated Fair or Poor (overall, kitchen or bathroom) by AI photo scoring in the last ${windowDays} days:`,
      ...lines,
    ].join('\n'),
  }
}

// ─── Tag state ──────────────────────────────────────────────────────────────

export type ApplyTagResult = 'applied' | 'refreshed' | 'reapplied'

/**
 * Apply a tag to a lead exactly once. While the tag is active, re-triggers
 * only refresh the trigger time (+ expiry for rule tags) — no duplicate
 * notes. If the tag had already expired (sweep removed it or is about to),
 * it is applied again with a fresh note.
 */
export async function applyLeadTagOnce(input: {
  email: string
  userId?: string
  tag: string
  note?: { subject: string; body: string }
  metadata?: Record<string, string | number | boolean>
  /** Rule tags pass RULE_TAG_TTL_DAYS; action tags omit (persistent). */
  expiresInDays?: number
}): Promise<ApplyTagResult> {
  const email = input.email.trim().toLowerCase()
  const now = new Date()
  const expiresAt = input.expiresInDays
    ? new Date(now.getTime() + input.expiresInDays * DAY_MS)
    : null

  try {
    await LeadTagStateModel.create({
      email,
      ...(input.userId ? { userId: input.userId } : {}),
      tag: input.tag,
      appliedAt: now,
      expiresAt,
      lastTriggerAt: now,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    })
  } catch (err: unknown) {
    if ((err as { code?: number }).code !== 11000) throw err

    // State exists — active or expired?
    const existing = await LeadTagStateModel.findOne({
      email,
      tag: input.tag,
    })
    if (!existing) {
      // Raced with the sweep's delete — retry as a fresh application.
      return applyLeadTagOnce(input)
    }
    const expired = existing.expiresAt != null && existing.expiresAt <= now
    existing.lastTriggerAt = now
    if (expiresAt) existing.expiresAt = expiresAt
    if (input.metadata) existing.metadata = input.metadata
    if (expired) {
      // Tag is off (or coming off) — put it back with a fresh note.
      existing.appliedAt = now
      await existing.save()
      await trackLeadActivitySafe({
        email,
        ruusterEvent: 'lead.tag_applied',
        tags: [input.tag],
        ...(input.note ? { note: input.note } : {}),
        metadata: { tag: input.tag, ...input.metadata },
      })
      return 'reapplied'
    }
    await existing.save()
    return 'refreshed'
  }

  await trackLeadActivitySafe({
    email,
    ruusterEvent: 'lead.tag_applied',
    tags: [input.tag],
    ...(input.note ? { note: input.note } : {}),
    metadata: { tag: input.tag, ...input.metadata },
  })
  return 'applied'
}

/**
 * Daily sweep: remove expired rule tags from SureSend and drop their state.
 * Removals go through the activity pipeline, so SureSend failures land on
 * the failed_leads retry queue like everything else.
 */
export async function removeExpiredLeadTags(limit = 100): Promise<{
  scanned: number
  removed: number
}> {
  const now = new Date()
  const expired = await LeadTagStateModel.find({
    expiresAt: { $ne: null, $lte: now },
  })
    .sort({ expiresAt: 1 })
    .limit(limit)

  let removed = 0
  for (const doc of expired) {
    try {
      await trackLeadActivitySafe({
        email: doc.email,
        ruusterEvent: 'lead.tag_removed',
        removeTags: [doc.tag],
        metadata: {
          tag: doc.tag,
          appliedAt: doc.appliedAt.toISOString(),
        },
      })
      await LeadTagStateModel.deleteOne({ _id: doc._id })
      removed++
    } catch (err) {
      logger.error(
        { err, data: { email: doc.email, tag: doc.tag } },
        '[LeadTags] Failed to remove expired tag',
      )
    }
  }
  return { scanned: expired.length, removed }
}

/** Record on-site activity (login / view / favorite). Never throws. */
export async function touchSiteUserActivity(userId: string): Promise<void> {
  try {
    await SiteUserModel.updateOne(
      { _id: userId },
      { $set: { lastActivityAt: new Date() } },
    )
  } catch (err) {
    logger.warn({ err, data: { userId } }, '[LeadTags] touch activity failed')
  }
}

// ─── Rule orchestration (each rule isolated — one failure blocks nothing) ───

export async function evaluateViewRules(input: {
  userId: string
  email: string
  mlsNumber: string
  zip?: string
  forRent?: boolean
  label?: string
  /** Repliers AI overall quality of the listing (active listings only). */
  condition?: string
  /** user.lastActivityAt read BEFORE this view. */
  previousActivityAt?: Date | null
}): Promise<void> {
  const { userId, email, mlsNumber } = input

  // "Reengaged Buyer" — back after ≥14 quiet days.
  try {
    if (isReengagement(input.previousActivityAt)) {
      await applyLeadTagOnce({
        email,
        userId,
        tag: TAG_REENGAGED_BUYER,
        expiresInDays: RULE_TAG_TTL_DAYS,
        metadata: { trigger: 'view', mlsNumber },
      })
    }
  } catch (err) {
    logger.error({ err, data: { email } }, '[LeadTags] reengagement rule failed')
  }

  // "Specific Home Interest" — same listing ≥10 views in 7 days.
  try {
    const views = await countViewsSince({
      userId,
      mlsNumber,
      since: new Date(Date.now() - SPECIFIC_HOME_WINDOW_DAYS * DAY_MS),
    })
    if (specificHomeReached(views)) {
      const where = input.label || `MLS# ${mlsNumber}`
      await applyLeadTagOnce({
        email,
        userId,
        tag: TAG_SPECIFIC_HOME,
        note: buildSpecificHomeNote({
          where,
          mlsNumber,
          viewsInWindow: views,
        }),
        expiresInDays: RULE_TAG_TTL_DAYS,
        metadata: { mlsNumber, viewsInWindow: views },
      })
    }
  } catch (err) {
    logger.error({ err, data: { email, mlsNumber } }, '[LeadTags] specific-home rule failed')
  }

  // "Browsing New Area" — ≥3 listings in a never-before-viewed zip, 60 days.
  try {
    if (input.zip) {
      const windowStart = new Date(Date.now() - NEW_AREA_WINDOW_DAYS * DAY_MS)
      const distinct = await countDistinctListingsInZipSince({
        userId,
        zip: input.zip,
        since: windowStart,
      })
      if (distinct >= NEW_AREA_LISTING_THRESHOLD) {
        const hadPrior = await hasViewsInZipBefore({
          userId,
          zip: input.zip,
          before: windowStart,
        })
        if (browsingNewAreaReached(distinct, hadPrior)) {
          await applyLeadTagOnce({
            email,
            userId,
            tag: TAG_BROWSING_NEW_AREA,
            note: buildBrowsingNewAreaNote({
              zip: input.zip,
              distinctListings: distinct,
            }),
            expiresInDays: RULE_TAG_TTL_DAYS,
            metadata: { zip: input.zip, distinctListings: distinct },
          })
        }
      }
    }
  } catch (err) {
    logger.error({ err, data: { email, zip: input.zip } }, '[LeadTags] new-area rule failed')
  }

  // "Investor: Fixer-Upper Interest" — 3+ different Fair/Poor homes in 30 days.
  // condition = lowest of overall / kitchen / bathroom (web worstConditionLabel).
  try {
    if (isFixerCondition(input.condition) && !input.forRent) {
      const homes = await listingsViewedWithConditionSince({
        userId,
        conditions: FIXER_CONDITIONS,
        since: new Date(Date.now() - FIXER_WINDOW_DAYS * DAY_MS),
      })
      if (homes.length >= FIXER_LISTING_THRESHOLD) {
        await applyLeadTagOnce({
          email,
          userId,
          tag: TAG_FIXER_UPPER_INVESTOR,
          note: buildFixerUpperNote({ homes }),
          expiresInDays: RULE_TAG_TTL_DAYS,
          metadata: { trigger: 'view', mlsNumbers: homes.map((h) => h.mlsNumber).join(',') },
        })
      }
    }
  } catch (err) {
    logger.error({ err, data: { email } }, '[LeadTags] fixer-upper rule failed')
  }

  // "Viewing Rentals" — any rental listing view (persistent action tag).
  try {
    if (input.forRent) {
      await applyLeadTagOnce({
        email,
        userId,
        tag: TAG_VIEWING_RENTALS,
        metadata: { mlsNumber },
      })
    }
  } catch (err) {
    logger.error({ err, data: { email } }, '[LeadTags] rentals rule failed')
  }
}

export async function evaluateFavoriteRules(input: {
  userId: string
  email: string
  mlsNumber: string
  /** user.lastActivityAt read BEFORE this favorite. */
  previousActivityAt?: Date | null
}): Promise<void> {
  try {
    if (isReengagement(input.previousActivityAt)) {
      await applyLeadTagOnce({
        email: input.email,
        userId: input.userId,
        tag: TAG_REENGAGED_BUYER,
        expiresInDays: RULE_TAG_TTL_DAYS,
        metadata: { trigger: 'favorite', mlsNumber: input.mlsNumber },
      })
    }
  } catch (err) {
    logger.error({ err, data: { email: input.email } }, '[LeadTags] favorite reengagement rule failed')
  }
}

/** Lead saved a search for Fair / Poor homes: tag as fixer-upper interest. */
export async function evaluateSavedSearchRules(input: {
  email: string
  userId?: string
  searchName: string
  filters: Record<string, unknown>
}): Promise<void> {
  try {
    if (!isFixerSearch(input.filters)) return
    await applyLeadTagOnce({
      email: input.email,
      ...(input.userId ? { userId: input.userId } : {}),
      tag: TAG_FIXER_UPPER_INVESTOR,
      note: buildFixerUpperNote({ homes: [], fromSearch: input.searchName }),
      expiresInDays: RULE_TAG_TTL_DAYS,
      metadata: { trigger: 'saved_search', searchName: input.searchName },
    })
  } catch (err) {
    logger.error({ err, data: { email: input.email } }, '[LeadTags] fixer-upper saved-search rule failed')
  }
}
