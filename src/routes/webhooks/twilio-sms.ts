import { Router, type Request, type Response } from 'express'
import { logger } from '../../services/instances.js'
import { applyInboundKeyword, twilioAuthToken, verifyTwilioSignature } from '../../services/smsAlerts.js'

/**
 * Twilio inbound messages (signed). In Twilio > Phone Numbers > the FHF
 * number > Messaging, set "A message comes in" to
 * <api>/api/webhooks/twilio-sms (HTTP POST). Records STOP / START so FHF
 * stops texting at once; Twilio also blocks texts to opted-out numbers.
 * Set TWILIO_SMS_WEBHOOK_URL if the public URL differs from the request's.
 */
const router = Router()

router.post('/', async (req: Request, res: Response) => {
  const token = twilioAuthToken()
  if (!token) return res.status(503).json({ message: 'Twilio not configured' })
  const url =
    process.env['TWILIO_SMS_WEBHOOK_URL']?.trim() || `${req.protocol}://${req.get('host')}${req.originalUrl}`
  const params: Record<string, string> = {}
  for (const [k, v] of Object.entries((req.body || {}) as Record<string, unknown>)) params[k] = String(v ?? '')
  if (!verifyTwilioSignature(token, url, params, req.get('X-Twilio-Signature') || '')) {
    return res.status(403).json({ message: 'Bad signature' })
  }
  try {
    const changed = await applyInboundKeyword(params['From'] || '', params['Body'] || '')
    if (changed) logger.info({ data: { changed } }, '[twilio-sms] keyword applied')
  } catch (err) {
    logger.warn({ err }, '[twilio-sms] keyword handling failed')
  }
  // Empty reply: Twilio's own STOP/START confirmations are enough.
  res.type('text/xml').send('<Response></Response>')
})

export default router
