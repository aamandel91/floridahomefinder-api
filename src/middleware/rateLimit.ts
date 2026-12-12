import { Request, Response, NextFunction } from 'express'
import rateLimit from 'express-rate-limit'

const rateLimitResponse = (message: string) => ({
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ message })
  },
})

/**
 * Login attempts: 10 requests per 15 minutes per IP.
 * Covers site-login, admin-login, and the OTP login flow.
 */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...rateLimitResponse('Too many login attempts, please try again in 15 minutes.'),
})

/**
 * Registration: 5 accounts per hour per IP.
 * Covers /register, /site-signup, and /signup.
 */
export const registerRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...rateLimitResponse('Too many registration attempts, please try again in an hour.'),
})

/**
 * Magic-link redeem: 20 requests per 15 minutes per IP.
 * Higher ceiling because legitimate users may click links from multiple devices/tabs.
 */
export const magicLinkRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...rateLimitResponse('Too many magic-link requests, please try again in 15 minutes.'),
})

/**
 * Public CRM lead capture: 10 requests per minute per IP.
 */
export const leadRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...rateLimitResponse('Too many requests'),
})

/**
 * Listing-page co-view beacon: 60 per minute per IP keeps one scraper or
 * bot from flooding "also viewed" data.
 */
export const coViewRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...rateLimitResponse('Too many requests'),
})

/**
 * Returns true if the request originates from an allowed frontend domain.
 * Browsers always send Origin (or Referer) for cross-origin requests.
 * Scrapers hitting the backend directly typically send neither.
 */
function isFromAllowedOrigin(req: Request): boolean {
  const origin = (req.headers['origin'] ?? '') as string
  const referer = (req.headers['referer'] ?? '') as string
  const check = (origin || referer).replace(/\/$/, '')
  if (!check) return false
  const allowed = [
    'http://localhost:3000',
    'http://localhost:3001',
    ...(process.env['APP_CORS_DOMAIN'] || '').split(',').filter(Boolean),
  ]
  return allowed.some((d) => check.startsWith(d.replace(/\/$/, '')))
}

/**
 * Block all search requests that do NOT originate from the site's frontend.
 * Passes when:
 *  1. Browser request with Origin/Referer matching allowed domains, OR
 *  2. Server-side Next.js SSR with valid X-Site-Token header.
 * Scrapers hitting the backend directly get 403.
 */
export function requireSiteOrigin(req: Request, res: Response, next: NextFunction): void {
  if (isFromAllowedOrigin(req)) {
    next()
    return
  }
  const internalToken = process.env['SITE_INTERNAL_TOKEN']
  if (internalToken && req.headers['x-site-token'] === internalToken) {
    next()
    return
  }
  res.status(403).json({ message: 'Forbidden' })
}

// No-op kept for import compatibility.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const searchRateLimit = (_req: Request, _res: Response, next: NextFunction): void => next()

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function unauthPageSizeCap(_req: Request, _res: Response, next: NextFunction): void {
  next()
}
