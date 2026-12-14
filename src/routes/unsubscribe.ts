import { Router } from 'express'
import { repliersService, sendgridService } from '../services/instances.js'
import config from '../config.js'
import { verifyUnsubscribeToken, generateUnsubscribeToken } from '../lib/unsubscribeToken.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { tagUnsubscribed } from '../services/alertTags.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { noteEmail } from '../services/emailLayout.js'
import { blockSpamCountries, unsubscribeLinkRateLimit } from '../middleware/spamGuard.js'

const router = Router()

/**
 * Public one-click unsubscribe endpoint. No authentication required.
 *
 * Accepts either:
 *   POST /unsubscribe  { email, token }
 *   GET  /unsubscribe?email=...&token=...   (for mailto: List-Unsubscribe-Post links)
 *
 * The token is HMAC-SHA256(UNSUBSCRIBE_HMAC_SECRET, email.toLowerCase()).
 * Generate it at email-send time via generateUnsubscribeToken() from
 * backend/src/lib/unsubscribeToken.ts.
 */
async function handleUnsubscribe(
  email: string | undefined,
  token: string | undefined,
  res: import('express').Response,
  next: import('express').NextFunction
) {
  if (!email || !token) {
    return res.status(400).json({ message: 'email and token are required' })
  }

  const secret = config.unsubscribe.hmac_secret
  if (!verifyUnsubscribeToken(email, token, secret)) {
    return res.status(403).json({ message: 'Invalid or expired unsubscribe token' })
  }

  try {
    void tagUnsubscribed(email)
    // Stops FHF's own emails too, not just the Repliers client record.
    await SiteUserModel.updateOne({ email: email.toLowerCase() }, { $set: { emailOptOut: true } })
    const result = await repliersService.clients.filter({ email, condition: 'EXACT' })
    const client = result.clients.at(0)
    if (!client) {
      // Return success so we don't leak whether an email is registered
      return res.json({ message: 'Unsubscribed' })
    }

    await repliersService.clients.update({
      clientId: client.clientId,
      agentId: client.agentId,
      preferences: { email: false, sms: false, unsubscribe: true }
    })

    res.json({ message: 'Unsubscribed' })
  } catch (err) {
    next(err)
  }
}

router.post('/', async (req, res, next) => {
  const { email, token } = req.body as { email?: string; token?: string }
  await handleUnsubscribe(email, token, res, next)
})

router.get('/', async (req, res, next) => {
  const { email, token } = req.query as { email?: string; token?: string }
  await handleUnsubscribe(email, token, res, next)
})

/**
 * Public: send a fresh one-click unsubscribe link to the given email address.
 * No token or login required. Always returns success to avoid email enumeration.
 *
 * POST /unsubscribe/send-link  { email }
 */
const SEND_LINK_REPLY = { message: 'If we have a record of that email, an unsubscribe link has been sent.' }

router.post(
  '/send-link',
  blockSpamCountries((_req, res) => {
    res.json(SEND_LINK_REPLY)
  }),
  unsubscribeLinkRateLimit,
  async (req, res, next) => {
    const { email } = req.body as { email?: string }

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ message: 'A valid email is required' })
    }

    // Fire-and-forget — never reveal whether the address is registered.
    ;(async () => {
      try {
        const secret = config.unsubscribe.hmac_secret
        const token = generateUnsubscribeToken(email.trim().toLowerCase(), secret)
        const params = new URLSearchParams({ email: email.trim(), token })
        const siteUrl = backendTenant.brand.siteUrl
        const unsubUrl = `${siteUrl}/unsubscribe?${params.toString()}`
        const teamName = backendTenant.brand.teamName

        const html = noteEmail({
          headline: 'Your unsubscribe link',
          paragraphs: [`You asked for an unsubscribe link for <strong>${escapeHtml(email.trim())}</strong>.`],
          button: { label: 'Unsubscribe', url: unsubUrl },
          after: ['If you did not ask for this, you can ignore this email.'],
        })

        await sendgridService.send({
          to: { email: email.trim() },
          fromName: teamName,
          subject: `Your unsubscribe link — ${teamName}`,
          html,
          signInLinks: false,
        })
      } catch {
        // Swallow errors — caller always gets 200
      }
    })()

    return res.json(SEND_LINK_REPLY)
  },
)

/**
 * Helper: generate a signed unsubscribe URL for a given email.
 * Use this in email template builders to append to your site's base URL:
 *   `/unsubscribe?email=<email>&token=<token>`
 */
export function buildUnsubscribeUrl(baseUrl: string, email: string): string {
  const token = generateUnsubscribeToken(email, config.unsubscribe.hmac_secret)
  const params = new URLSearchParams({ email, token })
  return `${baseUrl}/unsubscribe?${params.toString()}`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export default router
