import { Router, type NextFunction, type Request, type Response } from 'express'
import config from '../config.js'
import { alertLeadOwner, matchesForAgent, matchesForLead, myListingBuyers, type ToolUser } from '../services/agentTools.js'

/**
 * Reverse prospecting tool inside SureSend. Called server-to-server by the
 * web app's widget route, which verifies the SureSend signature and passes
 * the SureSend user who opened it (userId, userEmail) and, on a contact tab,
 * the lead's email. Auth: x-cron-secret.
 */
const router = Router()

function requireServerSecret(req: Request, res: Response, next: NextFunction) {
  const secret = config.cron.secret
  if (!secret) {
    res.status(503).json({ error: 'Server secret not configured' })
    return
  }
  if (req.headers['x-cron-secret'] !== secret) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

router.use(requireServerSecret)

function toolUser(req: Request): ToolUser {
  const src = { ...(req.query as Record<string, unknown>), ...((req.body || {}) as Record<string, unknown>) }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)
  return { id: text(src['userId']), email: text(src['userEmail'])?.toLowerCase() }
}

function fail(res: Response, err: unknown) {
  console.error('[agent-tools]', err)
  res.status(500).json({ error: 'Something went wrong. Try again in a minute.' })
}

/** GET /agent-tools/matches?userId= — daily matches for my leads (14 days). */
router.get('/matches', async (req, res) => {
  try {
    res.json(await matchesForAgent(toolUser(req)))
  } catch (err) {
    fail(res, err)
  }
})

/** GET /agent-tools/lead?email= — daily matches for one lead (30 days). */
router.get('/lead', async (req, res) => {
  const email = typeof req.query['email'] === 'string' ? req.query['email'].trim() : ''
  if (!/@/.test(email)) {
    res.status(400).json({ error: 'Lead email is required' })
    return
  }
  try {
    res.json(await matchesForLead(email))
  } catch (err) {
    fail(res, err)
  }
})

/** GET /agent-tools/my-listings?userId=&userEmail= — my listings and the buyers who fit them. */
router.get('/my-listings', async (req, res) => {
  try {
    res.json(await myListingBuyers(toolUser(req)))
  } catch (err) {
    fail(res, err)
  }
})

/** POST /agent-tools/alert-owner { userId, userEmail, mlsNumber, buyerEmail } */
router.post('/alert-owner', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>
  const mlsNumber = typeof body['mlsNumber'] === 'string' ? body['mlsNumber'].trim() : ''
  const buyerEmail = typeof body['buyerEmail'] === 'string' ? body['buyerEmail'].trim().toLowerCase() : ''
  if (!mlsNumber || !/@/.test(buyerEmail)) {
    res.status(400).json({ error: 'mlsNumber and buyerEmail are required' })
    return
  }
  try {
    const result = await alertLeadOwner(toolUser(req), mlsNumber, buyerEmail)
    if ('error' in result) {
      res.status(result.status).json({ error: result.error })
      return
    }
    res.json(result)
  } catch (err) {
    fail(res, err)
  }
})

export default router
