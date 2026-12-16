import { Router, type NextFunction, type Request, type Response } from 'express'
import config from '../config.js'
import {
  convertAutoSearch,
  countCriteria,
  createAgentSearch,
  deleteAgentSearch,
  listLeadSearches,
  setLeadAutoSearch,
  updateAgentSearch,
  type AgentContext,
} from '../services/agentSearches.js'
import { mlsCriteriaOptions } from '../services/mlsCriteria.js'
import { isMlsValueField, mlsFieldValues } from '../services/mlsValues.js'
import {
  createAgentHomeValue,
  listAgentHomeValues,
  stopAgentHomeValue,
} from '../services/agentHomeValues.js'

/**
 * Agent controls for a lead's saved searches. Called server-to-server by the
 * web app's SureSend widget routes, which verify the SureSend signature and
 * pass the lead's email. Auth: x-cron-secret.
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

function agentContext(req: Request): AgentContext {
  const src = { ...(req.query as Record<string, unknown>), ...((req.body || {}) as Record<string, unknown>) }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)
  return {
    email: text(src['email']) || '',
    fullName: text(src['fullName']),
    phone: text(src['phone']),
    agentName: text(src['agentName']),
    agentEmail: text(src['agentEmail']),
  }
}

function requireEmail(ctx: AgentContext, res: Response): boolean {
  if (!/@/.test(ctx.email)) {
    res.status(400).json({ error: 'Lead email is required' })
    return false
  }
  return true
}

/** GET /agent-searches/options — criteria choices for the agent form. */
router.get('/options', (_req, res) => {
  res.json(mlsCriteriaOptions())
})

/**
 * GET /agent-searches/values?field=city|zip|mlsArea|subdivision|street|officeName|officeId&q=
 * Real MLS values for a pick list, A-Z. Typed fields need q (2+ letters).
 */
router.get('/values', async (req, res, next) => {
  try {
    const field = req.query['field']
    if (!isMlsValueField(field)) return res.status(400).json({ error: 'Unknown field' })
    res.json({ values: await mlsFieldValues(field, req.query['q']) })
  } catch (err) {
    next(err)
  }
})

/** GET /agent-searches/home-values?email= — the lead's active home value alerts. */
router.get('/home-values', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    res.json({ homeValues: await listAgentHomeValues(ctx.email) })
  } catch (err) {
    next(err)
  }
})

/** POST /agent-searches/home-values { email, address, city, zip, unit?, lat, long, beds, baths, sqft, yearBuilt, biweekly } */
router.post('/home-values', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    res.status(201).json({ homeValue: await createAgentHomeValue(ctx, req.body || {}) })
  } catch (err) {
    next(err)
  }
})

/** DELETE /agent-searches/home-values/:id?email= — stop one alert. */
router.delete('/home-values/:id', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    const ok = await stopAgentHomeValue(ctx, String(req.params['id']))
    if (!ok) return res.status(404).json({ error: 'Home value alert not found' })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/** POST /agent-searches/count { criteria } — live count, 30-day volume, sample. */
router.post('/count', async (req, res, next) => {
  try {
    res.json(await countCriteria((req.body || {}).criteria))
  } catch (err) {
    next(err)
  }
})

/** GET /agent-searches?email= — the lead's FHF searches and auto-search state. */
router.get('/', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    res.json(await listLeadSearches(ctx.email))
  } catch (err) {
    next(err)
  }
})

/** POST /agent-searches { email, name, criteria, frequency, sendCurrentNow, notes, cc?, agentCopy?, household? } */
router.post('/', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    res.status(201).json({ search: await createAgentSearch(ctx, req.body || {}) })
  } catch (err) {
    next(err)
  }
})

/** PUT /agent-searches/lead-auto { email, enabled } */
router.put('/lead-auto', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    res.json({ lead: await setLeadAutoSearch(ctx, (req.body || {}).enabled === true) })
  } catch (err) {
    next(err)
  }
})

/** PATCH /agent-searches/:id { email, name?, criteria?, frequency?, status?, sendCurrentNow?, cc?, agentCopy?, household? } */
router.patch('/:id', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    const search = await updateAgentSearch(ctx, String(req.params['id']), req.body || {})
    if (!search) return res.status(404).json({ error: 'Search not found' })
    res.json({ search })
  } catch (err) {
    next(err)
  }
})

/** POST /agent-searches/:id/convert { email, name? } — auto-search → saved search. */
router.post('/:id/convert', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    const search = await convertAutoSearch(ctx, String(req.params['id']), req.body || {})
    if (!search) return res.status(404).json({ error: 'Auto-search not found' })
    res.json({ search })
  } catch (err) {
    next(err)
  }
})

/** DELETE /agent-searches/:id?email= */
router.delete('/:id', async (req, res, next) => {
  try {
    const ctx = agentContext(req)
    if (!requireEmail(ctx, res)) return
    const ok = await deleteAgentSearch(ctx, String(req.params['id']))
    if (!ok) return res.status(404).json({ error: 'Search not found' })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

export default router
