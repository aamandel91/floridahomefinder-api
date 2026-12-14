/** Alert frequencies a buyer can pick on the site (pacing in alertPacing.ts). */
export const SITE_ALERT_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const

/** A known frequency from a request body, else undefined. */
export function siteAlertFrequency(v: unknown): string | undefined {
  const f = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return (SITE_ALERT_FREQUENCIES as readonly string[]).includes(f) ? f : undefined
}
