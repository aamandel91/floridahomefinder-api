/**
 * Public lead event feed for outside tools (Ruuster parity: GET /v1/events).
 *
 *   GET /api/lead-events?cursor=<last event id>&kinds=lead.favorite,lead.tour_request&limit=100
 *   Authorization: Bearer fc_live_...   (an admin-made API key, read scope)
 *
 * Oldest first after the cursor; pass back nextCursor to keep polling.
 * Without a cursor it starts at ?since= (ISO time), default 24 hours ago.
 * Events are kept 90 days.
 */
import { Router, type Request, type Response } from 'express'

import { extractBearerToken, verifyApiKey } from '../mcp/apiKeys.js'
import { LeadWebhookError, listLeadEvents } from '../services/leadEvents.js'

const router = Router()
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

router.get('/', async (req: Request, res: Response) => {
  const key = await verifyApiKey(extractBearerToken(req.get('authorization')))
  if (!key || !key.scopes.includes('read')) {
    res.status(401).json({ message: 'A valid API key is required (Authorization: Bearer fc_live_...)' })
    return
  }
  try {
    res.json(
      await listLeadEvents({
        cursor: str(req.query['cursor']),
        since: str(req.query['since']),
        kinds: str(req.query['kinds'])?.split(','),
        email: str(req.query['email']),
        limit: Number(req.query['limit']) || 100,
      }),
    )
  } catch (err) {
    if (err instanceof LeadWebhookError) {
      res.status(400).json({ message: err.message })
      return
    }
    res.status(500).json({ message: 'Feed failed' })
  }
})

export default router
