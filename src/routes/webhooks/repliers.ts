import { Router, Request, Response, NextFunction } from 'express'
import {
  RepliersWebhookEventModel,
  RepliersWebhookSubscriptionModel,
} from '../../models/RepliersWebhook.js'
import { logger } from '../../services/instances.js'
import config from '../../config.js'
import {
  acceptHandshake,
  eventNameFromBody,
  listingRefsFromBody,
  listingWebhookStatus,
  registerListingWebhooks,
  secretsMatch,
} from '../../services/repliersListingWebhooks.js'

const router = Router()

/** Subscription management is internal: same x-cron-secret as routes/cron.ts. */
function requireCronSecret(req: Request, res: Response, next: NextFunction) {
  const secret = config.cron.secret
  if (!secret) {
    res.status(503).json({ error: 'Cron secret not configured' })
    return
  }
  if (req.headers['x-cron-secret'] !== secret) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

function headerStr(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const v = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(v)) return v[0]
  return typeof v === 'string' ? v : undefined
}

function redactSecret(row: Record<string, unknown>): Record<string, unknown> {
  const { hookSecret, hook_secret, ...rest } = row
  const secret = hookSecret ?? hook_secret
  return { ...rest, has_hook_secret: !!secret }
}

router.get('/subscriptions', requireCronSecret, async (req, res, next) => {
  try {
    const rows = await RepliersWebhookSubscriptionModel.find()
      .sort({ createdAt: -1 })
      .lean()
    res.json({
      subscriptions: rows.map((r) =>
        redactSecret({ ...r, id: r._id, hook_secret: r.hookSecret }),
      ),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/subscriptions', requireCronSecret, async (req, res, next) => {
  try {
    const { webhookId, event, targetUrl, configuration } = req.body as {
      webhookId?: number
      event?: string
      targetUrl?: string
      configuration?: Record<string, unknown>
    }
    if (!webhookId || !event || !targetUrl) {
      return res
        .status(400)
        .json({ message: 'webhookId, event, and targetUrl are required' })
    }
    const row = await RepliersWebhookSubscriptionModel.create({
      webhookId,
      event,
      targetUrl,
      hookSecret: '',
      configuration,
      active: true,
    })
    res.json({
      subscription: redactSecret({
        ...row.toObject(),
        id: row.id,
        hook_secret: row.hookSecret,
      }),
    })
  } catch (err) {
    next(err)
  }
})

/**
 * POST /subscriptions/register (x-cron-secret)
 *
 * Subscribes listing.created / listing.updated / listing.deleted, each with its
 * own target URL. Body: { receiverUrl? } — defaults to
 * LISTING_ALERTS_WEBHOOK_TARGET_URL, e.g.
 * https://floridahomefinder-api.onrender.com/api/webhooks/repliers
 */
router.post('/subscriptions/register', requireCronSecret, async (req, res, next) => {
  try {
    const { receiverUrl } = (req.body ?? {}) as { receiverUrl?: string }
    const url = receiverUrl || config.listingAlerts.webhook_target_url
    if (!url) {
      return res.status(400).json({ message: 'receiverUrl is required (or set LISTING_ALERTS_WEBHOOK_TARGET_URL)' })
    }
    res.json({ results: await registerListingWebhooks(url) })
  } catch (err) {
    next(err)
  }
})

/** GET /status (x-cron-secret): subscriptions + last 24 h of events. */
router.get('/status', requireCronSecret, async (_req, res, next) => {
  try {
    res.json(await listingWebhookStatus())
  } catch (err) {
    next(err)
  }
})

router.delete('/subscriptions/:id', requireCronSecret, async (req, res, next) => {
  try {
    await RepliersWebhookSubscriptionModel.deleteOne({ _id: req.params.id })
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.get('/events', requireCronSecret, async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query['limit']) || 50, 500)
    const rows = await RepliersWebhookEventModel.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean()
    res.json({ events: rows })
  } catch (err) {
    next(err)
  }
})

router.post('/', async (req, res, next) => {
  try {
    const headers = req.headers as Record<string, string | string[] | undefined>
    const hookSecret = headerStr(headers, 'x-hook-secret')
    const apiKey = headerStr(headers, 'x-api-key')
    const body = (req.body as Record<string, unknown>) || {}
    const subId = typeof req.query['sub'] === 'string' ? req.query['sub'] : undefined

    // Handshake: only for the pending row we just created (?sub=), never "any".
    if (hookSecret && Object.keys(body).length === 0) {
      if (!(await acceptHandshake(subId, hookSecret))) {
        logger.warn({ data: { subId } }, '[webhook:repliers] handshake with no pending subscription')
        return res.status(404).json({ error: 'unknown subscription' })
      }
      logger.info({ data: { subId } }, '[webhook:repliers] handshake accepted')
      res.set('X-Hook-Secret', hookSecret)
      return res.status(200).send('')
    }

    if (!apiKey) return res.status(401).json({ error: 'unauthorized' })
    const sub = subId && /^[a-f0-9]{24}$/.test(subId)
      ? await RepliersWebhookSubscriptionModel.findById(subId)
      : await RepliersWebhookSubscriptionModel.findOne({ hookSecret: apiKey, active: true })
    if (!sub || !sub.active || !sub.hookSecret || !secretsMatch(sub.hookSecret, apiKey)) {
      logger.warn('[webhook:repliers] event with unrecognized x-api-key')
      return res.status(401).json({ error: 'unauthorized' })
    }

    const eventName = eventNameFromBody(body, sub.event)
    if (eventName.startsWith('listing.')) {
      // Keep only what the drain job needs; never the hook secret in the body.
      const refs = listingRefsFromBody(body)
      if (refs.length) {
        await RepliersWebhookEventModel.insertMany(refs.map((ref) => ({
          webhookSubscriptionId: sub._id, event: eventName, payload: ref, status: 'received',
        })))
      } else {
        await RepliersWebhookEventModel.create({
          webhookSubscriptionId: sub._id, event: eventName, status: 'skipped', error: 'no mlsNumber in data',
          payload: { keys: Object.keys(body), dataKeys: Object.keys((body['data'] as object) ?? {}) },
        })
      }
    } else {
      const { hook: _hook, ...rest } = body
      await RepliersWebhookEventModel.create({
        webhookSubscriptionId: sub._id, event: eventName, payload: rest, status: 'received',
      })
    }
    void RepliersWebhookSubscriptionModel.updateOne({ _id: sub._id }, { $set: { lastEventAt: new Date() } }).catch(() => {})

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
