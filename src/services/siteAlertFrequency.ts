/**
 * Alert frequencies a buyer can pick on the site (pacing in alertPacing.ts).
 * Instant searches are checked every 10 minutes (processInstantDigests); the
 * rest go out in the daily run (6:30 AM Eastern by default).
 */
export const SITE_ALERT_FREQUENCIES = ['instant', 'daily', 'weekly', 'monthly'] as const

/** A known frequency from a request body, else undefined. */
export function siteAlertFrequency(v: unknown): string | undefined {
  const f = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return (SITE_ALERT_FREQUENCIES as readonly string[]).includes(f) ? f : undefined
}
