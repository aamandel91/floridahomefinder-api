import {
  listingUrl,
  trackLeadActivitySafe,
  type LeadActivity,
} from './leadActivity.js'
import { countViewsOnDay, recordViewEvent } from './viewEvents.js'
import { listingsService, logger } from './instances.js'

/**
 * Repeat-view alert (Ruuster `viewsToday` parity).
 *
 * Every logged-in property view flows through POST /api/auth/site-search-history
 * which calls `recordListingView`. Views are appended to the shared
 * `lead_view_events` log (services/viewEvents.ts) and counted per lead, per
 * listing, per day (America/New_York). The moment a lead views the same home
 * for the 3rd time in one day we tag them `Hot Lead: Repeat Viewer` and drop
 * a note with the listing on their SureSend timeline. Fires exactly once per
 * listing per day — only the request that lands the 3rd view sees count === 3.
 *
 * No SureSend *event* is sent here on purpose: the pixel/server already send
 * a property_view for the visit itself — a second one would double count.
 * The tag + note are the alert.
 */

export const REPEAT_VIEW_THRESHOLD = 3

/** YYYY-MM-DD in America/New_York — exported for tests. */
export function dayKeyET(date: Date = new Date()): string {
  // en-CA renders ISO-style YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/** True only on the exact crossing — exported for tests. */
export function thresholdReached(count: number): boolean {
  return count === REPEAT_VIEW_THRESHOLD
}

/** Pure activity builder — exported for tests. */
export function buildRepeatViewActivity(input: {
  email: string
  mlsNumber: string
  viewsToday: number
  address?: string
  price?: number
}): LeadActivity {
  const where = input.address || `MLS# ${input.mlsNumber}`
  return {
    email: input.email,
    ruusterEvent: 'lead.repeat_view',
    tags: ['Hot Lead: Repeat Viewer'],
    note: {
      subject: `Hot Lead: Repeat Viewer — ${where}`,
      body: [
        `Viewed ${where} ${input.viewsToday} times today.`,
        `MLS#: ${input.mlsNumber}`,
        input.price ? `Price: $${input.price.toLocaleString('en-US')}` : null,
        'Ruuster parity: viewsToday reached 3.',
      ]
        .filter(Boolean)
        .join('\n'),
    },
    property: {
      mlsNumber: input.mlsNumber,
      ...(input.address ? { address: input.address } : {}),
      ...(typeof input.price === 'number' ? { price: input.price } : {}),
      ...(listingUrl(input.mlsNumber)
        ? { url: listingUrl(input.mlsNumber)! }
        : {}),
    },
    metadata: {
      source: 'repeat_view_tracker',
      viewsToday: input.viewsToday,
    },
  }
}

/**
 * Store one logged-in property view and fire the alert at the threshold.
 * Never throws — call with `void` from the route.
 */
export async function recordListingView(input: {
  userId: string
  email: string
  mlsNumber: string
  label?: string
  zip?: string
  forRent?: boolean
  condition?: string
}): Promise<void> {
  try {
    await recordViewEvent({
      userId: input.userId,
      email: input.email,
      mlsNumber: input.mlsNumber,
      ...(input.label ? { label: input.label } : {}),
      ...(input.zip ? { zip: input.zip } : {}),
      ...(input.condition ? { condition: input.condition } : {}),
      forRent: input.forRent === true,
    })
    const count = await countViewsOnDay({
      userId: input.userId,
      mlsNumber: input.mlsNumber,
      day: dayKeyET(),
    })

    if (!thresholdReached(count)) return

    // Threshold crossed — best-effort enrichment with live listing data.
    let address = input.label
    let price: number | undefined
    try {
      const listing = await listingsService.single({
        mlsNumber: input.mlsNumber,
      } as Parameters<typeof listingsService.single>[0])
      const anyListing = listing as unknown as Record<string, unknown>
      const addr = anyListing['address'] as Record<string, unknown> | undefined
      const street = [addr?.['streetNumber'], addr?.['streetName'], addr?.['streetSuffix']]
        .filter(Boolean)
        .join(' ')
      const city = addr?.['city'] ? String(addr['city']) : ''
      const pretty = [street, city].filter(Boolean).join(', ')
      if (pretty) address = pretty
      const listPrice = Number(anyListing['listPrice'])
      if (Number.isFinite(listPrice) && listPrice > 0) price = listPrice
    } catch (err) {
      logger.warn(
        { err, data: { mlsNumber: input.mlsNumber } },
        '[RepeatView] Listing enrichment failed — using history label',
      )
    }

    await trackLeadActivitySafe(
      buildRepeatViewActivity({
        email: input.email,
        mlsNumber: input.mlsNumber,
        viewsToday: count,
        ...(address ? { address } : {}),
        ...(price !== undefined ? { price } : {}),
      }),
    )
  } catch (err) {
    // Belt-and-braces: view counting must never break the history route.
    logger.error({ err, data: { mlsNumber: input.mlsNumber } }, '[RepeatView] Failed to record view')
  }
}
