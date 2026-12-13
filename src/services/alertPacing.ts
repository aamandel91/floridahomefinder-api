/**
 * Saved-search alert pacing: slow down instead of stopping.
 *
 * Buyers often start looking 12 to 18 months before they buy, so a search
 * never stops just because the lead went quiet. The send interval steps down
 * with time since the lead last engaged, to a floor of one email a quarter,
 * and snaps back to daily on any engagement (click, site visit, saved home,
 * criteria change).
 *
 * The lead's CRM stage can also hold alerts: Under Contract / Pending pause
 * them (they resume on their own when the stage moves back), and closed or
 * do-not-contact stages hold them too. Nothing is deleted.
 */

export type AlertTier = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly'

const DAY_MS = 24 * 60 * 60 * 1000

/** [max days since engagement, tier, days between sends] */
export const ALERT_TIERS: ReadonlyArray<readonly [number, AlertTier, number]> = [
  [30, 'daily', 1],
  [90, 'weekly', 7],
  [180, 'biweekly', 14],
  [365, 'monthly', 30],
  [Infinity, 'quarterly', 90],
]

export function alertTier(lastEngagedAt: Date | undefined, now: Date): {
  tier: AlertTier
  intervalDays: number
} {
  const days = lastEngagedAt
    ? Math.max(0, (now.getTime() - lastEngagedAt.getTime()) / DAY_MS)
    : 0
  for (const [maxDays, tier, intervalDays] of ALERT_TIERS) {
    if (days < maxDays) return { tier, intervalDays }
  }
  return { tier: 'quarterly', intervalDays: 90 }
}

/**
 * True when an email may go out today under the lead's tier. Daily searches
 * are always due (the digest job runs once a day). Slower tiers wait until
 * the interval has passed since the last email, measured with a 12-hour grace
 * so a run that starts a little earlier than yesterday's still counts.
 */
export function isEmailDue(
  lastEmailAt: Date | undefined,
  intervalDays: number,
  now: Date,
): boolean {
  if (intervalDays <= 1 || !lastEmailAt) return true
  const elapsed = now.getTime() - lastEmailAt.getTime()
  return elapsed >= intervalDays * DAY_MS - 12 * 60 * 60 * 1000
}

/** Latest of the given dates (undefined entries ignored). */
export function latestDate(...dates: Array<Date | undefined | null>): Date | undefined {
  let best: Date | undefined
  for (const d of dates) {
    if (!d) continue
    const t = new Date(d)
    if (Number.isNaN(t.getTime())) continue
    if (!best || t > best) best = t
  }
  return best
}

export type StageHold = { reason: string; kind: 'under_contract' | 'stopped' }

const UNDER_CONTRACT = /under\s*contract|pending/i
const STOPPED = /closed|past\s*client|trash|do\s*not\s*contact|\bdnc\b|archive|real\s*estate\s*agent/i

/**
 * Whether the lead's SureSend stage holds their alerts. Under Contract and
 * Pending pause (and resume when the stage changes back). Closed, past client,
 * trash, do-not-contact and agent stages also hold. Any other stage sends.
 */
export function stageHold(stage: string | undefined | null): StageHold | null {
  const s = (stage || '').trim()
  if (!s) return null
  if (UNDER_CONTRACT.test(s)) return { reason: s, kind: 'under_contract' }
  if (STOPPED.test(s)) return { reason: s, kind: 'stopped' }
  return null
}

const BASE_DAYS: Record<string, number> = { daily: 1, weekly: 7, biweekly: 14, monthly: 30, quarterly: 90 }

/**
 * The slower of the chosen frequency (alertFrequency, e.g. an agent's
 * "weekly") and the engagement tier. Quiet leads still slow down from there;
 * a chosen frequency is never sped up.
 */
export function alertPace(
  alertFrequency: string | undefined,
  lastEngagedAt: Date | undefined,
  now: Date,
): { tier: AlertTier; intervalDays: number } {
  const byEngagement = alertTier(lastEngagedAt, now)
  const base = BASE_DAYS[String(alertFrequency || 'daily').toLowerCase()] ?? 1
  if (base <= byEngagement.intervalDays) return byEngagement
  const tier = (Object.keys(BASE_DAYS).find((k) => BASE_DAYS[k] === base) || 'daily') as AlertTier
  return { tier, intervalDays: base }
}
