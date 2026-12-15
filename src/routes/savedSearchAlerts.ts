import { Router, type Request, type Response } from 'express'

import { verifyEngagementToken } from '../lib/emailEngagementToken.js'
import { searchIdFromCampaign } from '../services/alertEmailLog.js'
import { logger, siteSavedSearchDigestService } from '../services/instances.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { tagUnsubscribed } from '../services/alertTags.js'
import { SAVED_HOMES_CAMPAIGN, stopSavedHomeAlerts } from '../services/savedHomeAlerts.js'
import { OPEN_HOUSES_CAMPAIGN, stopOpenHouseEmails } from '../services/openHouseEmail.js'
import { SOLD_ALERTS_CAMPAIGN, stopSoldAlerts } from '../services/soldAlerts.js'
import { ALL_EMAILS_CAMPAIGN, BLACK, GOLD, LINE, SANS, SERIF } from '../services/emailLayout.js'
import { SiteUserModel } from '../models/SiteUser.js'

/**
 * "Stop this alert" from a saved-search email. The signed token is the
 * credential (same model as /unsubscribe). GET shows a confirmation page;
 * POST is the RFC 8058 one-click unsubscribe that mail clients call from the
 * List-Unsubscribe header. Only the one search is paused, never all email.
 */
const router = Router()

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

async function stop(
  token: string,
): Promise<{ name: string; searchId: string; copy: boolean } | null> {
  const payload = verifyEngagementToken(token, 'stop')
  if (payload?.campaign === ALL_EMAILS_CAMPAIGN) {
    await SiteUserModel.updateOne({ email: payload.email.toLowerCase() }, { $set: { emailOptOut: true } })
    void tagUnsubscribed(payload.email)
    logger.info({ data: { email: payload.email } }, '[savedSearchAlerts] all emails stopped from email')
    return { name: 'all', searchId: ALL_EMAILS_CAMPAIGN, copy: false }
  }
  if (payload?.campaign === OPEN_HOUSES_CAMPAIGN) {
    await stopOpenHouseEmails(payload.email)
    logger.info({ data: { email: payload.email } }, '[savedSearchAlerts] open house emails stopped from email')
    return { name: 'weekend open houses', searchId: OPEN_HOUSES_CAMPAIGN, copy: false }
  }
  if (payload?.campaign === SAVED_HOMES_CAMPAIGN) {
    await stopSavedHomeAlerts(payload.email)
    logger.info({ data: { email: payload.email } }, '[savedSearchAlerts] saved-home alerts stopped from email')
    return { name: 'your saved homes', searchId: SAVED_HOMES_CAMPAIGN, copy: false }
  }
  if (payload?.campaign === SOLD_ALERTS_CAMPAIGN) {
    await stopSoldAlerts(payload.email)
    logger.info({ data: { email: payload.email } }, '[savedSearchAlerts] sold-home emails stopped from email')
    return { name: 'homes selling near you', searchId: SOLD_ALERTS_CAMPAIGN, copy: false }
  }
  const searchId = searchIdFromCampaign(payload?.campaign)
  if (!payload || !searchId) return null
  const doc = await siteSavedSearchDigestService.stopFromEmail(searchId, payload.email)
  if (!doc) return null
  logger.info({ data: { searchId, email: payload.email } }, '[savedSearchAlerts] stopped from email')
  void tagUnsubscribed(payload.email, doc.name)
  return { name: doc.name, searchId, copy: doc.stoppedCopy === true }
}

function page(title: string, body: string): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Jost:wght@400;600&family=Cormorant+Garamond:ital,wght@1,500&display=swap" rel="stylesheet"></head>
<body style="margin:0;background:#fff;font-family:${SANS};color:${BLACK}">
<div style="max-width:520px;margin:48px auto;border:1px solid ${LINE};padding:32px 28px">
<div style="text-align:center;margin:0 0 18px"><img src="${site}/brand/mandel-team-logo-two-color-black-960.png" alt="${escapeHtml(backendTenant.brand.teamName)}" width="180" style="width:180px;height:auto"></div>
<div style="width:48px;height:2px;background:${GOLD};margin:0 auto 22px"></div>
<h1 style="font-family:${SERIF};font-style:italic;font-weight:500;font-size:30px;margin:0 0 12px;text-align:center">${escapeHtml(title)}</h1>
<p style="font-size:16px;line-height:1.6;color:#333;margin:0 0 24px;text-align:center">${body}</p>
<a href="${site}/account/saved-searches" style="display:block;background:${BLACK};color:#fff;text-align:center;text-decoration:none;font-weight:600;letter-spacing:0.04em;padding:14px 12px">Manage my searches</a>
</div></body></html>`
}

router.get('/stop/:token', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store')
  try {
    const done = await stop(String(req.params['token'] || ''))
    if (!done) {
      res.status(400).type('html').send(page('This link has expired', 'Sign in to manage your saved searches.'))
      return
    }
    if (done.searchId === ALL_EMAILS_CAMPAIGN) {
      res.type('html').send(page('You’re unsubscribed', 'We won’t send you any more listing alerts or other marketing emails. Emails you ask for, like a sign-in link, still arrive.'))
      return
    }
    res.type('html').send(
      done.copy
        ? page(
            'Copies stopped',
            `We won't send you copies of <strong>${escapeHtml(done.name)}</strong> anymore. The person you shop with still gets their alert.`,
          )
        : page(
            'Alert stopped',
            `We won't email you about <strong>${escapeHtml(done.name)}</strong> anymore. Your other searches keep running. You can turn this one back on any time.`,
          ),
    )
  } catch (err) {
    logger.error({ err }, '[savedSearchAlerts] stop failed')
    res.status(500).type('html').send(page('Something went wrong', 'Please try again in a minute.'))
  }
})

router.post('/stop/:token', async (req: Request, res: Response) => {
  try {
    const done = await stop(String(req.params['token'] || ''))
    res.status(done ? 200 : 400).json({ ok: !!done })
  } catch (err) {
    logger.error({ err }, '[savedSearchAlerts] one-click stop failed')
    res.status(500).json({ ok: false })
  }
})

export default router
