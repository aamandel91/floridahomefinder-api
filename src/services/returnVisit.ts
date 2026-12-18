import { SiteUserModel } from '../models/SiteUser.js'
import { trackLeadActivitySafe, type LeadActivity } from './leadActivity.js'
import { logger } from './instances.js'
import { nextBusinessDay } from './suresend.js'

/**
 * Return-visit tracking (Ruuster `lead.login` parity).
 *
 * Only first-time sign-ups used to reach SureSend. Now the first successful
 * login (password, Google, Facebook, magic link) in any rolling 24h window
 * per lead fires: a `login` event, the `Website Return Visit` tag, and a
 * call task for the agent assigned to the person in SureSend (tasks created
 * on a person route to their assigned user automatically).
 *
 * Dedupe: an atomic findOneAndUpdate claims the 24h slot before any SureSend
 * call, so concurrent logins / magic-link double-clicks can never
 * double-fire, and a SureSend outage just moves delivery to the retry queue.
 */

export const RETURN_VISIT_WINDOW_MS = 24 * 60 * 60 * 1000

export type ReturnVisitProvider = 'password' | 'google' | 'facebook' | 'magic-link'

/** Pure window check — exported for tests. */
export function returnVisitDue(
  lastReturnVisitAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!lastReturnVisitAt) return true
  return now.getTime() - lastReturnVisitAt.getTime() >= RETURN_VISIT_WINDOW_MS
}

/** Pure activity builder — exported for tests. */
export function buildReturnVisitActivity(input: {
  email: string
  name?: string
  provider: ReturnVisitProvider
}): LeadActivity {
  const displayName = input.name?.trim() || input.email
  return {
    email: input.email,
    eventType: 'login',
    ruusterEvent: 'lead.login',
    tags: ['Website Return Visit'],
    task: {
      name: `Call ${displayName} — returned to the website`,
      type: 'call',
      dueDateTime: nextBusinessDay(),
    },
    metadata: {
      source: 'site_login',
      provider: input.provider,
    },
  }
}

/**
 * Claim this user's 24h return-visit slot and fire the CRM activity.
 * Never throws and never blocks the login response — call with `void`.
 */
export async function recordReturnVisit(
  userId: string,
  provider: ReturnVisitProvider,
): Promise<void> {
  try {
    const now = new Date()
    const cutoff = new Date(now.getTime() - RETURN_VISIT_WINDOW_MS)
    // Atomic claim: only matches when the slot is free (never fired, or the
    // last fire is older than 24h). A concurrent login loses the race and
    // gets null — no double events.
    const user = await SiteUserModel.findOneAndUpdate(
      {
        _id: userId,
        $or: [
          { lastReturnVisitAt: { $exists: false } },
          { lastReturnVisitAt: null },
          { lastReturnVisitAt: { $lt: cutoff } },
        ],
      },
      { $set: { lastReturnVisitAt: now } },
      { returnDocument: 'after' },
    )
      .select('email name')
      .lean()

    if (!user) {
      logger.info(
        { data: { userId, provider } },
        '[ReturnVisit] Login within 24h of last tracked visit — skipped',
      )
      return
    }

    await trackLeadActivitySafe(
      buildReturnVisitActivity({
        email: user.email,
        name: user.name,
        provider,
      }),
    )
  } catch (err) {
    // Belt-and-braces: a failure here must never break a login response.
    logger.error({ err, data: { userId, provider } }, '[ReturnVisit] Failed to record return visit')
  }
}
