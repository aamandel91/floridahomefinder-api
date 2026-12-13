import crypto from 'node:crypto'

import config from '../config.js'

/**
 * Stateless lead-engagement tokens for alert emails (listing digests, CRM
 * batch drips, welcome emails, listing alerts).
 *
 * Every listing link in those emails carries `?utm_medium=email&le=<token>`,
 * and every HTML body carries a 1px open pixel. The token binds the recipient
 * email (+ MLS number for clicks) so when the lead lands we know exactly who
 * they are — no login required — and can fire the SureSend event and
 * ssIdentify the pixel. HMAC-signed, no Mongo writes at send time (digests
 * go to hundreds of recipients × dozens of listings).
 *
 * Format: v1.<base64url(json payload)>.<base64url(HMAC-SHA256(secret, "<purpose>.<b64>"))>
 * (three dot-separated segments)
 * Signing covers the purpose so an open-pixel token can never be replayed as
 * a click token (and vice versa).
 */

export type EngagementPurpose = 'click' | 'open' | 'stop'

export interface EngagementTokenPayload {
  email: string
  mlsNumber?: string
  campaign?: string
  /** Epoch seconds. */
  exp: number
}

export const ENGAGEMENT_TOKEN_TTL_DAYS = 45

function secret(): string {
  const value =
    process.env['LEAD_ENGAGEMENT_SECRET'] || config.unsubscribe.hmac_secret
  if (!value) {
    throw new Error(
      'LEAD_ENGAGEMENT_SECRET is not set (falls back to UNSUBSCRIBE_HMAC_SECRET / AUTH_AGENTS_SIGNATURE_SALT)',
    )
  }
  return value
}

function signature(purpose: EngagementPurpose, b64: string): string {
  return crypto
    .createHmac('sha256', secret())
    .update(`${purpose}.${b64}`)
    .digest('base64url')
}

export function signEngagementToken(input: {
  email: string
  purpose: EngagementPurpose
  mlsNumber?: string
  campaign?: string
  ttlDays?: number
}): string {
  const ttlDays = input.ttlDays ?? ENGAGEMENT_TOKEN_TTL_DAYS
  const payload: EngagementTokenPayload = {
    email: input.email.trim().toLowerCase(),
    ...(input.mlsNumber ? { mlsNumber: input.mlsNumber } : {}),
    ...(input.campaign ? { campaign: input.campaign } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlDays * 24 * 60 * 60,
  }
  const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `v1.${b64}.${signature(input.purpose, b64)}`
}

export function verifyEngagementToken(
  token: string,
  purpose: EngagementPurpose,
): EngagementTokenPayload | null {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const [, b64, sig] = parts
  const expected = signature(purpose, b64)
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(
      Buffer.from(b64, 'base64url').toString('utf8'),
    ) as EngagementTokenPayload
    if (!payload.email || typeof payload.exp !== 'number') return null
    if (payload.exp * 1000 < Date.now()) return null
    return payload
  } catch {
    return null
  }
}
