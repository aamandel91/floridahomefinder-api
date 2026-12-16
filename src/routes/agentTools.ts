import { Router, type NextFunction, type Request, type Response } from 'express'
import config from '../config.js'
import {
  alertLeadOwner,
  emailHomeToLead,
  logHomeText,
  matchesForAgent,
  matchesForLead,
  myListingBuyers,
  propertyFacts,
  sellerDemand,
  type ToolUser,
} from '../services/agentTools.js'
import { autosuggestService } from '../services/instances.js'
import { autosuggestAddressSchema } from '../validate/autosuggest.js'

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

/** POST /agent-tools/send-email and /log-text { userId, mlsNumber, buyerEmail } */
for (const [path, run] of [
  ['/send-email', (req: Request, mls: string, email: string) => emailHomeToLead(toolUser(req), email, mls)],
  ['/log-text', (_req: Request, mls: string, email: string) => logHomeText(email, mls)],
] as const) {
  router.post(path, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>
    const mlsNumber = typeof body['mlsNumber'] === 'string' ? body['mlsNumber'].trim() : ''
    const buyerEmail = typeof body['buyerEmail'] === 'string' ? body['buyerEmail'].trim().toLowerCase() : ''
    if (!mlsNumber || !/@/.test(buyerEmail)) {
      res.status(400).json({ error: 'mlsNumber and buyerEmail are required' })
      return
    }
    try {
      const result = await run(req, mlsNumber, buyerEmail)
      if ('error' in result) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.json(result)
    } catch (err) {
      fail(res, err)
    }
  })
}

/** GET /agent-tools/address?q= — county-record address suggestions (seller presentation). */
router.get('/address', async (req, res) => {
  const { error, value } = autosuggestAddressSchema.validate({ q: req.query['q'] })
  if (error) {
    res.status(400).json({ error: error.message })
    return
  }
  try {
    res.json({ suggestions: await autosuggestService.address(value) })
  } catch (err) {
    fail(res, err)
  }
})

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** GET /agent-tools/property?lat=&long=&publicRecordId= — beds/baths/sqft/year from county records. */
router.get('/property', async (req, res) => {
  const lat = num(req.query['lat'])
  const long = num(req.query['long'])
  if (lat == null || long == null) {
    res.status(400).json({ error: 'lat and long are required' })
    return
  }
  try {
    const id = typeof req.query['publicRecordId'] === 'string' ? req.query['publicRecordId'] : undefined
    res.json(await propertyFacts(lat, long, id))
  } catch (err) {
    fail(res, err)
  }
})

/** POST /agent-tools/seller-demand { address, zip, city, lat, long, price, beds } — buyer counts, no names. */
router.post('/seller-demand', async (req, res) => {
  const b = (req.body || {}) as Record<string, unknown>
  const price = num(b['price'])
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)
  if (!price || price < 10_000) {
    res.status(400).json({ error: 'Enter the expected list price' })
    return
  }
  if (!text(b['zip']) && !text(b['city']) && num(b['lat']) == null) {
    res.status(400).json({ error: 'Pick an address first' })
    return
  }
  try {
    res.json(
      await sellerDemand({
        address: text(b['address']),
        zip: text(b['zip']),
        city: text(b['city']),
        lat: num(b['lat']),
        long: num(b['long']),
        price,
        beds: num(b['beds']),
      }),
    )
  } catch (err) {
    fail(res, err)
  }
})

export default router
