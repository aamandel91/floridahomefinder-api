import { Router, Request, Response, NextFunction } from 'express'
import {
  getSavedHomeValueForAccount,
  previewHomeValue,
  processDueHomeValueUpdates,
  sendTestHomeValueEmail,
  subscribeHomeValue,
  unsubscribeByToken,
} from '../services/homeValueSubscription.js'
import type { IHomeValueAddress, IHomeValueDetails } from '../models/HomeValueSubscription.js'
import type { CmaResult } from '../services/cma.js'
import { countAreaBuyers } from '../services/areaBuyers.js'
import { publicSellerDemand } from '../services/agentTools.js'
import jwt from 'jsonwebtoken'
import { jwtKeys, requireAuth } from '../middleware/auth.js'

const router = Router()

/**
 * GET /api/home-value/me
 * Latest saved home valuation for the authenticated site user.
 */
router.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Forbidden' })
    }
    const email = typeof req.user.email === 'string' ? req.user.email : ''
    if (!email.includes('@')) {
      return res.status(401).json({ message: 'Unauthorized' })
    }
    const siteUserId =
      (typeof req.user.userId === 'string' && req.user.userId) ||
      (typeof req.user.sub === 'string' && req.user.sub) ||
      undefined
    const saved = await getSavedHomeValueForAccount({ email, siteUserId })
    if (!saved) {
      return res.status(404).json({ message: 'No saved home valuation' })
    }
    return res.json(saved)
  } catch (err) {
    return next(err)
  }
})

function parseAddressDetails(body: Record<string, unknown>): {
  address: IHomeValueAddress
  details: IHomeValueDetails
  lat?: number
  long?: number
} {
  const addressRaw = (body['address'] || {}) as Record<string, unknown>
  const detailsRaw = (body['details'] || {}) as Record<string, unknown>
  const fullAddress =
    typeof body['fullAddress'] === 'string' ? body['fullAddress'] : undefined

  const address: IHomeValueAddress = {
    fullText: fullAddress || (typeof addressRaw['fullText'] === 'string' ? addressRaw['fullText'] : undefined),
    streetNumber: addressRaw['streetNumber'] != null ? String(addressRaw['streetNumber']) : undefined,
    streetName: addressRaw['streetName'] != null ? String(addressRaw['streetName']) : undefined,
    streetSuffix: addressRaw['streetSuffix'] != null ? String(addressRaw['streetSuffix']) : undefined,
    unitNumber: addressRaw['unitNumber'] != null ? String(addressRaw['unitNumber']) : undefined,
    city: addressRaw['city'] != null ? String(addressRaw['city']) : undefined,
    zip: addressRaw['zip'] != null ? String(addressRaw['zip']) : undefined,
    state: addressRaw['state'] != null ? String(addressRaw['state']) : 'FL',
  }

  const details: IHomeValueDetails = {
    propertyType: detailsRaw['propertyType'] != null ? String(detailsRaw['propertyType']) : undefined,
    numBedrooms: detailsRaw['numBedrooms'] != null ? Number(detailsRaw['numBedrooms']) : undefined,
    numBathrooms: detailsRaw['numBathrooms'] != null ? Number(detailsRaw['numBathrooms']) : undefined,
    sqft: detailsRaw['sqft'] != null ? Number(detailsRaw['sqft']) : undefined,
    yearBuilt: detailsRaw['yearBuilt'] != null ? Number(detailsRaw['yearBuilt']) : undefined,
    swimmingPool: detailsRaw['swimmingPool'] != null ? String(detailsRaw['swimmingPool']) : undefined,
  }

  const lat = body['lat'] != null ? Number(body['lat']) : undefined
  const long = body['long'] != null ? Number(body['long']) : undefined

  return {
    address,
    details,
    lat: Number.isFinite(lat) ? lat : undefined,
    long: Number.isFinite(long) ? long : undefined,
  }
}

function mapCmaError(err: unknown, res: Response, next: NextFunction) {
  const msg = err instanceof Error ? err.message : ''
  if (msg === 'NO_COMPS') {
    return res.status(422).json({ message: 'Not enough comparable sales found for this address.' })
  }
  if (msg === 'GEOCODE_FAILED') {
    return res.status(422).json({ message: 'Unable to locate this address. Please verify and try again.' })
  }
  if (msg === 'INVALID_EMAIL') {
    return res.status(400).json({ message: 'A valid email is required.' })
  }
  if (msg === 'INVALID_ADDRESS') {
    return res.status(400).json({ message: 'A valid address is required.' })
  }
  return next(err)
}

/**
 * POST /api/home-value/subscribe
 * Upsert biweekly subscription, send initial valuation email, tag CRM.
 */
router.post('/subscribe', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const email = typeof body['email'] === 'string' ? body['email'] : ''
    const name = typeof body['name'] === 'string' ? body['name'] : undefined
    const phone = typeof body['phone'] === 'string' ? body['phone'] : undefined
    const suresendLeadId =
      typeof body['suresendLeadId'] === 'string'
        ? body['suresendLeadId']
        : typeof body['personId'] === 'string'
          ? body['personId']
          : undefined

    const { address, details, lat, long } = parseAddressDetails(body)
    if (!email) {
      return res.status(400).json({ message: 'email is required' })
    }
    if (!address.fullText && !address.city && !address.streetName) {
      return res.status(400).json({ message: 'address is required' })
    }

    // Optional precomputed estimate from the same submit (avoids double CMA).
    let estimate: CmaResult | undefined
    const est = body['estimate'] as Record<string, unknown> | undefined
    if (est && typeof est['value'] === 'number') {
      const searchRaw = (est['search'] || {}) as Record<string, unknown>
      estimate = {
        value: Number(est['value']),
        low: Number(est['low'] ?? est['estimateLow'] ?? 0),
        high: Number(est['high'] ?? est['estimateHigh'] ?? 0),
        confidence: Number(est['confidence'] ?? 50),
        comparablesUsed: Number(est['comparablesUsed'] ?? 0),
        pricePerSqft: est['pricePerSqft'] != null ? Number(est['pricePerSqft']) : undefined,
        comparables: Array.isArray(est['comparables'])
          ? (est['comparables'] as CmaResult['comparables'])
          : [],
        lat,
        long,
        search: {
          radiusMiles: Number(searchRaw['radiusMiles'] ?? 0.75),
          soldMonths: Number(searchRaw['soldMonths'] ?? 6),
          livingAreaPct: Number(searchRaw['livingAreaPct'] ?? 0.2),
          widened: Array.isArray(searchRaw['widened'])
            ? (searchRaw['widened'] as string[])
            : [],
          minComps: Number(searchRaw['minComps'] ?? 3),
          maxComps: Number(searchRaw['maxComps'] ?? 6),
        },
      }
    }

    // Optional site-user link when Authorization header is a site_user JWT.
    let siteUserId: string | undefined
    const authHeader = req.headers.authorization
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.slice(7), jwtKeys.public, {
          algorithms: ['RS256'],
        }) as { role?: string; userId?: string | number; sub?: string }
        if (decoded.role === 'site_user') {
          siteUserId =
            (typeof decoded.userId === 'string' && decoded.userId) ||
            (typeof decoded.sub === 'string' && decoded.sub) ||
            undefined
        }
      } catch {
        // Ignore invalid tokens on public subscribe — email still identifies the lead.
      }
    }

    const result = await subscribeHomeValue({
      email,
      name,
      phone,
      siteUserId,
      address,
      details,
      lat,
      long,
      estimate,
      suresendLeadId,
      sendInitialEmail: body['sendInitialEmail'] !== false,
      biweeklyOptIn: body['biweeklyOptIn'] === true,
    })

    res.json({ ok: true, ...result })
  } catch (err) {
    mapCmaError(err, res, next)
  }
})

/**
 * GET|POST /api/home-value/unsubscribe?token=
 * One-click unsubscribe for home value update emails.
 */
async function handleUnsubscribe(req: Request, res: Response, next: NextFunction) {
  try {
    const token =
      (typeof req.query['token'] === 'string' && req.query['token']) ||
      (typeof (req.body as { token?: string })?.token === 'string' &&
        (req.body as { token: string }).token) ||
      ''
    await unsubscribeByToken(token)
    // Prefer HTML for email link clicks; JSON for API clients.
    const accept = String(req.headers.accept || '')
    if (accept.includes('application/json') || req.method === 'POST') {
      return res.json({ message: 'Unsubscribed from home value updates' })
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Unsubscribed</title></head>
<body style="font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:0 16px">
  <h1 style="font-size:22px">You are unsubscribed</h1>
  <p>You will no longer receive biweekly home value updates. You can request a new estimate anytime on our site.</p>
</body></html>`)
  } catch (err) {
    next(err)
  }
}

/**
 * GET /api/home-value/buyers?zip=&city=&lat=&long=&price=&beds=
 * Count of site buyers looking for a home like this one. With a price it uses
 * the same matching as the agent tool's Seller presentation and adds the
 * breakdown (savedSearch, browsing, activeLast30Days, priceLow, priceHigh).
 * Without a price: buyers in the area. `count` is null below 3.
 */
router.get('/buyers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query as Record<string, string | undefined>
    const num = (v?: string) => (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : undefined)
    const zip = /^\d{5}$/.test(q['zip'] ?? '') ? q['zip'] : undefined
    const city = q['city']?.trim().slice(0, 80) || undefined
    if (!zip && !city) {
      return res.status(400).json({ message: '"zip" or "city" is required' })
    }
    const price = num(q['price'])
    if (price && price >= 10_000) {
      const demand = await publicSellerDemand({
        zip,
        city,
        lat: num(q['lat']),
        long: num(q['long']),
        price,
        beds: num(q['beds']),
      })
      return res.json(demand ?? { count: null })
    }
    const count = await countAreaBuyers({ zip, city, lat: num(q['lat']), long: num(q['long']) })
    res.json({ count })
  } catch (err) {
    next(err)
  }
})

router.get('/unsubscribe', handleUnsubscribe)
router.post('/unsubscribe', handleUnsubscribe)

export default router

/** Admin handlers mounted under /api/admin/home-value */
export const homeValueAdminRouter = Router()

homeValueAdminRouter.post('/preview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const { address, details, lat, long } = parseAddressDetails(body)
    if (!address.fullText && !address.city && !address.streetName) {
      return res.status(400).json({ message: 'address is required' })
    }
    const toName = typeof body['toName'] === 'string' ? body['toName'] : undefined
    const result = await previewHomeValue({ address, details, lat, long, toName })
    res.json({
      estimate: result.estimate.value,
      estimateLow: result.estimate.low,
      estimateHigh: result.estimate.high,
      confidence: result.estimate.confidence,
      comparablesUsed: result.estimate.comparablesUsed,
      comparables: result.estimate.comparables,
      subject: result.subject,
      html: result.html,
      text: result.text,
      reportUrl: result.reportUrl,
      reportToken: result.reportToken,
    })
  } catch (err) {
    mapCmaError(err, res, next)
  }
})

homeValueAdminRouter.post('/test-email', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const toEmail =
      (typeof body['to'] === 'string' && body['to']) ||
      (typeof body['toEmail'] === 'string' && body['toEmail']) ||
      (typeof req.user?.email === 'string' && req.user.email) ||
      ''
    if (!toEmail.includes('@')) {
      return res.status(400).json({ message: 'to email is required' })
    }
    const { address, details, lat, long } = parseAddressDetails(body)
    if (!address.fullText && !address.city && !address.streetName) {
      return res.status(400).json({ message: 'address is required' })
    }
    const toName =
      (typeof body['toName'] === 'string' && body['toName']) ||
      undefined
    const result = await sendTestHomeValueEmail({
      toEmail,
      toName,
      address,
      details,
      lat,
      long,
    })
    res.json({
      ok: true,
      messageId: result.messageId,
      estimate: result.estimate.value,
      estimateLow: result.estimate.low,
      estimateHigh: result.estimate.high,
      comparables: result.estimate.comparables,
    })
  } catch (err) {
    mapCmaError(err, res, next)
  }
})

/** Exported for cron route */
export { processDueHomeValueUpdates }
