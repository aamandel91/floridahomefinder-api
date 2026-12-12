export const FEED_MAX_AGE_HOURS = 12

export type FeedFreshness = {
  lastUpdated: string
  ageHours: number
  stale: boolean
  maxAgeHours: number
}

export type FeedStatusFailure = {
  stale: true
  maxAgeHours: number
  message: string
}

/**
 * The feed's own timestamp is each board's newest listing `timestamps.idxUpdated`
 * — the same value MLS "Data last updated" disclosures render. A missing board
 * stamp fails closed. When several boards are configured, the oldest stamp is
 * the one that must still be inside the refresh window.
 */
export function selectFeedLastUpdated(
  stamps: Array<string | null | undefined>,
): string | null {
  if (stamps.length === 0) return null
  const valid: string[] = []
  for (const stamp of stamps) {
    if (typeof stamp !== 'string' || !Number.isFinite(new Date(stamp).getTime())) {
      return null
    }
    valid.push(stamp)
  }
  return valid.reduce((oldest, stamp) =>
    new Date(stamp).getTime() < new Date(oldest).getTime() ? stamp : oldest,
  )
}

export function evaluateFeedStatus(
  stamps: Array<string | null | undefined>,
  now = new Date(),
): FeedFreshness | FeedStatusFailure {
  const lastUpdated = selectFeedLastUpdated(stamps)
  if (!lastUpdated) {
    return {
      stale: true,
      maxAgeHours: FEED_MAX_AGE_HOURS,
      message: 'MLS feed did not provide a last-updated value',
    }
  }
  return checkFeedFreshness(lastUpdated, now)
}

export function checkFeedFreshness(
  lastUpdated: string,
  now = new Date(),
  maxAgeHours = FEED_MAX_AGE_HOURS,
): FeedFreshness {
  const updatedAt = new Date(lastUpdated)
  const ageMs = now.getTime() - updatedAt.getTime()
  const ageHours = ageMs / 3_600_000
  const stale =
    !Number.isFinite(updatedAt.getTime()) ||
    ageHours < 0 ||
    ageHours > maxAgeHours

  return {
    lastUpdated,
    ageHours: Number.isFinite(ageHours) ? ageHours : Number.POSITIVE_INFINITY,
    stale,
    maxAgeHours,
  }
}
