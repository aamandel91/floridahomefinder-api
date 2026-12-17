import { Router, type Request, type Response } from 'express'

import {
  PIXEL_GIF,
  buildClickActivityFromToken,
  claimEmailOpen,
  isAllowedClickTarget,
} from '../services/emailEngagement.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { tenant as countryclubTenant } from '../config/tenants/countryclub.js'
import { trackLeadActivitySafe } from '../services/leadActivity.js'
import { leadRateLimit } from '../middleware/rateLimit.js'
import { logger } from '../services/instances.js'
import { recordAlertEngagement } from '../services/alertEmailLog.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { recordSendOpen } from '../services/emailSendLog.js'
import { logEmailClick } from '../services/trafficEmailReport.js'

/** Per-email open/click counts and the search's engagement clock (alert pacing). */
async function recordAlertEngagementSafe(input: {
  kind: 'open' | 'click'
  email: string
  campaign?: unknown
  mlsNumber?: string
}): Promise<void> {
  try {
    if (input.kind === 'click') {
      await logEmailClick({
        email: input.email,
        campaign: typeof input.campaign === 'string' ? input.campaign : undefined,
      })
    }
    const searchId = await recordAlertEngagement({
      kind: input.kind,
      email: input.email,
      campaign: typeof input.campaign === 'string' ? input.campaign : undefined,
      mlsNumber: input.mlsNumber,
    })
    // Only clicks count as engagement for pacing: opens are inflated by
    // Apple Mail Privacy and link scanners.
    if (searchId && input.kind === 'click') {
      await SavedSearchModel.updateOne({ _id: searchId }, { $set: { lastEngagedAt: new Date() } })
    }
  } catch (err) {
    logger.warn({ err }, '[emailEngagement] alert log update failed')
  }
}

/**
 * Lead-engagement endpoints for email opens and clicks.
 *
 *   GET  /open/:token   — 1px tracking pixel embedded in listing emails.
 *   POST /click         — called by the site when a lead lands with an `le`
 *                         token + utm_medium=email in the URL.
 *   GET  /click/:token?to=  — listing links to FloridaCountryClubHomes, which
 *                         can't read `le`: records the click, then redirects.
 *
 * Both are unauthenticated by design: the HMAC-signed token is the credential
 * (same model as /unsubscribe). Clicks fire a SureSend `email_click` event
 * and return the recipient email so the site can ssIdentify the pixel. Opens
 * fire a day-deduped informational `email_open` event only.
 */

const router = Router()

function respondPixel(res: Response): void {
  res.set({
    'Content-Type': 'image/gif',
    'Content-Length': String(PIXEL_GIF.length),
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Expires: '0',
  })
  res.send(PIXEL_GIF)
}

router.get('/open/:token', async (req: Request, res: Response) => {
  // Always return the pixel — a bad token must never break the email render.
  respondPixel(res)

  try {
    const result = await claimEmailOpen(req.params.token)
    if (!result) return
    if (!result.fresh) return // already recorded for this recipient/campaign/day
    await trackLeadActivitySafe(result.activity)
    await recordAlertEngagementSafe({
      kind: 'open',
      email: result.activity.email,
      campaign: result.activity.metadata?.['campaign'],
    })
    const campaign = result.activity.metadata?.['campaign']
    await recordSendOpen({
      email: result.activity.email,
      campaign: typeof campaign === 'string' ? campaign : undefined,
    }).catch((err) => logger.warn({ err }, '[emailEngagement] send log update failed'))
    logger.info(
      {
        data: {
          email: result.activity.email,
          campaign: result.activity.metadata?.['campaign'],
        },
      },
      '[emailEngagement] open recorded',
    )
  } catch (err) {
    logger.error({ err }, '[emailEngagement] open recording failed')
  }
})

router.post('/click', leadRateLimit, async (req: Request, res: Response) => {
  const { token, landingUrl } = (req.body ?? {}) as {
    token?: string
    landingUrl?: string
  }
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ message: 'token is required' })
  }

  const activity = await buildClickActivityFromToken(token, landingUrl)
  if (!activity) {
    // Invalid/expired token — the listing page still works, we just can't
    // identify the lead. 200 keeps the client quiet.
    return res.json({ success: true, identified: false })
  }

  await trackLeadActivitySafe(activity)
  await recordAlertEngagementSafe({
    kind: 'click',
    email: activity.email,
    campaign: activity.metadata?.['campaign'],
    mlsNumber: activity.property?.mlsNumber,
  })
  logger.info(
    {
      data: {
        email: activity.email,
        mlsNumber: activity.property?.mlsNumber,
        campaign: activity.metadata?.['campaign'],
      },
    },
    '[emailEngagement] click recorded',
  )
  return res.json({ success: true, identified: true, email: activity.email })
})

router.get('/click/:token', async (req: Request, res: Response) => {
  const to = typeof req.query['to'] === 'string' ? req.query['to'] : ''
  const target = isAllowedClickTarget(to, [countryclubTenant.brand.domain])
    ? to
    : backendTenant.brand.siteUrl
  try {
    const activity = await buildClickActivityFromToken(req.params.token, target)
    if (activity) {
      await trackLeadActivitySafe(activity)
      await recordAlertEngagementSafe({
        kind: 'click',
        email: activity.email,
        campaign: activity.metadata?.['campaign'],
        mlsNumber: activity.property?.mlsNumber,
      })
    }
  } catch (err) {
    // Never block the lead from the listing over tracking.
    logger.warn({ err }, '[emailEngagement] redirect click recording failed')
  }
  res.redirect(302, target)
})

export default router
