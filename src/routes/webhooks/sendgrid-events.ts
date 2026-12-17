import { Router, type Request, type Response } from 'express'
import { logger } from '../../services/instances.js'
import { stopAlertsForBounce, stopEmailsForSpamReport } from '../../services/alertTags.js'
import { bounceReason, isSpamReport, verifySendgridSignature, type SgEvent } from '../../lib/alertTagRules.js'
import { storeSendgridEvents } from '../../services/trafficEmailReport.js'

/**
 * SendGrid Event Webhook (signed). Turn on in SendGrid > Mail Settings >
 * Event Webhook with "Bounced", "Dropped" and "Spam Reports" events and Signed
 * Event Webhook on; put the verification key in SENDGRID_EVENT_WEBHOOK_PUBLIC_KEY.
 * Hard bounces pause site alerts; spam reports pause alerts and all marketing email.
 * URL: <api>/api/webhooks/sendgrid-events
 */
const router = Router()

router.post('/', async (req: Request, res: Response) => {
  const key = process.env['SENDGRID_EVENT_WEBHOOK_PUBLIC_KEY']?.trim()
  if (!key) return res.status(503).json({ message: 'Event webhook not configured' })
  const raw = (req as Request & { rawBody?: Buffer }).rawBody
  const sig = req.get('X-Twilio-Email-Event-Webhook-Signature') || ''
  const ts = req.get('X-Twilio-Email-Event-Webhook-Timestamp') || ''
  if (!raw || !sig || !ts || !verifySendgridSignature(key, raw, sig, ts)) {
    return res.status(403).json({ message: 'Bad signature' })
  }
  const events = Array.isArray(req.body) ? (req.body as SgEvent[]) : []
  let stored = 0
  try {
    stored = await storeSendgridEvents(events as Record<string, unknown>[])
  } catch (err) {
    logger.warn({ err }, '[sendgrid-events] storing events failed')
  }
  let stopped = 0
  for (const e of events) {
    if (isSpamReport(e) && e.email) {
      try {
        stopped += await stopEmailsForSpamReport(e.email)
      } catch (err) {
        logger.warn({ err }, '[sendgrid-events] spam report handling failed')
      }
      continue
    }
    const reason = bounceReason(e)
    if (!reason || !e.email) continue
    try {
      stopped += await stopAlertsForBounce(e.email, reason)
    } catch (err) {
      logger.warn({ err }, '[sendgrid-events] bounce handling failed')
    }
  }
  res.json({ ok: true, stopped, stored })
})

export default router
