import type { Request, Response, NextFunction, RequestHandler } from 'express'
import rateLimit from 'express-rate-limit'
import { sanitizeIpAddr } from '../lib/xffprovider.js'

/**
 * Countries whose form submissions are dropped. Override with
 * SPAM_BLOCKED_COUNTRIES (comma-separated ISO codes, or "none" to turn off).
 * Keep in sync with the web's src/utils/spamCountries.ts.
 */
export const DEFAULT_BLOCKED_COUNTRIES = ['CN', 'RU', 'NG', 'PK', 'BD', 'VN', 'ID', 'IN', 'IR', 'KP', 'BY']

export function blockedCountries(env = process.env['SPAM_BLOCKED_COUNTRIES']): Set<string> {
  if (env === undefined || env.trim() === '') return new Set(DEFAULT_BLOCKED_COUNTRIES)
  if (env.trim().toLowerCase() === 'none') return new Set()
  return new Set(env.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean))
}

/** The visitor's IP: Cloudflare's header (Render sits behind Cloudflare), else req.ip. */
export function formVisitorIp(req: Request): string {
  const cf = req.headers['cf-connecting-ip']
  const ip = (Array.isArray(cf) ? cf[0] : cf) || req.ip || ''
  return sanitizeIpAddr(ip)
}

let warnedNoCountry = false

/**
 * Drop a submission from a blocked country. The sender gets the same answer as
 * a real success (`fakeOk`), so spammers have nothing to adapt to; with no
 * fakeOk the request gets a plain 403.
 */
export function blockSpamCountries(fakeOk?: (req: Request, res: Response) => void): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const raw = req.headers['cf-ipcountry']
    const country = String((Array.isArray(raw) ? raw[0] : raw) ?? '').toUpperCase()
    if (!country) {
      if (!warnedNoCountry) {
        warnedNoCountry = true
        console.warn('[spam-guard] no cf-ipcountry header; country block is not active')
      }
      return next()
    }
    if (!blockedCountries().has(country)) return next()
    console.info(`[spam-guard] dropped ${req.method} ${req.originalUrl} from country=${country}`)
    if (fakeOk) return fakeOk(req, res)
    res.status(403).json({ message: 'This form is not available in your region.' })
  }
}

/** Contact and info-request forms: 5 per 10 minutes per visitor. */
export const contactFormRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: formVisitorIp,
  handler: (_req, res) => {
    res.status(429).json({ message: 'Too many submissions. Please try again in a few minutes or call us.' })
  },
})

/** "Email me an unsubscribe link": 3 per hour per visitor (each one sends an email). */
export const unsubscribeLinkRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: formVisitorIp,
  handler: (_req, res) => {
    res.status(429).json({ message: 'Too many requests. Please try again later.' })
  },
})
