/**
 * Search Console through the site owner's own Google sign-in (Andy
 * 2026-12-18). Google's "email not found" bug blocks adding new service
 * accounts as Search Console users, so Page Health can instead read with a
 * one-time "Allow" from an account that already has the property.
 *
 * Admin > Page Health > Connect Google opens Google's consent screen
 * (read-only Search Console scope). Google sends the browser back to
 * GET /api/seo-health/google/callback, which stores the refresh token in
 * Mongo (seo_health_google). When connected, Page Health uses it before the
 * service account.
 *
 * Env: GSC_OAUTH_CLIENT_SECRET (the web OAuth client's secret) and
 * GSC_OAUTH_CLIENT_ID (defaults to OAUTH_GOOGLE_CLIENT_ID, the site's Google
 * sign-in client). The client must list the callback URL as an authorized
 * redirect URI.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import mongoose from 'mongoose'

const COLLECTION = 'seo_health_google'
const DOC_ID = 'search_console'
const SCOPES = 'https://www.googleapis.com/auth/webmasters.readonly openid email'
const STATE_TTL_MS = 15 * 60_000

type Stored = { _id: string; refreshToken: string; email?: string; connectedAt: Date }

const clientId = () => process.env['GSC_OAUTH_CLIENT_ID'] || process.env['OAUTH_GOOGLE_CLIENT_ID'] || ''
const clientSecret = () => process.env['GSC_OAUTH_CLIENT_SECRET'] || ''

export function oauthConfigured(): boolean {
  return !!(clientId() && clientSecret())
}

function col() {
  const d = mongoose.connection.db
  if (!d) throw new Error('Database not connected')
  return d.collection<Stored>(COLLECTION)
}

function stateKey(): string {
  const key = process.env['CRON_SECRET'] || process.env['JWT_PRIVATE_KEY'] || ''
  if (!key) throw new Error('No signing secret for the Google state')
  return key
}

/** Pure: signed, expiring state so only an admin-started flow can save a token. Exported for tests. */
export function signState(now: number, key: string): string {
  const exp = String(now + STATE_TTL_MS)
  return `${exp}.${createHmac('sha256', key).update(`gsc.${exp}`).digest('base64url')}`
}

export function verifyState(state: string, now: number, key: string): boolean {
  const [exp, sig] = state.split('.')
  if (!exp || !sig || Number(exp) < now) return false
  const want = Buffer.from(createHmac('sha256', key).update(`gsc.${exp}`).digest('base64url'))
  const got = Buffer.from(sig)
  return got.length === want.length && timingSafeEqual(got, want)
}

export function callbackUrl(host: string): string {
  return process.env['GSC_OAUTH_REDIRECT_URI'] || `https://${host}/api/seo-health/google/callback`
}

export function authUrl(host: string): string {
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: callbackUrl(host),
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: signState(Date.now(), stateKey()),
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function tokenCall(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
  })
  const body = (await res.json()) as { access_token?: string; refresh_token?: string; id_token?: string; error?: string; error_description?: string }
  if (!res.ok || !body.access_token) throw new Error(`Google token: ${body.error_description || body.error || res.status}`)
  return body
}

/** Finishes the consent flow. Returns the Google account that allowed it. */
export async function finishConnect(code: string, state: string, host: string): Promise<string | undefined> {
  if (!verifyState(state, Date.now(), stateKey())) throw new Error('This link expired. Start again from Admin > Page Health.')
  const body = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(host) })
  if (!body.refresh_token) throw new Error('Google sent no refresh token. Remove the app at myaccount.google.com/permissions and connect again.')
  let email: string | undefined
  try {
    const payload = JSON.parse(Buffer.from((body.id_token || '').split('.')[1] || '', 'base64url').toString()) as { email?: string }
    email = payload.email
  } catch {
    // The email is only shown in Admin; the connection works without it.
  }
  await col().updateOne(
    { _id: DOC_ID },
    { $set: { refreshToken: body.refresh_token, email, connectedAt: new Date() } },
    { upsert: true },
  )
  return email
}

export async function googleConnection(): Promise<{ connected: boolean; email?: string; connectedAt?: Date; configured: boolean }> {
  const doc = await col().findOne({ _id: DOC_ID })
  return { connected: !!doc, email: doc?.email, connectedAt: doc?.connectedAt, configured: oauthConfigured() }
}

export async function disconnectGoogle(): Promise<void> {
  await col().deleteOne({ _id: DOC_ID })
}

/** Access token from the stored sign-in, or null when not connected. */
export async function oauthAccessToken(): Promise<string | null> {
  if (!oauthConfigured()) return null
  const doc = await col().findOne({ _id: DOC_ID })
  if (!doc) return null
  const body = await tokenCall({ grant_type: 'refresh_token', refresh_token: doc.refreshToken })
  return body.access_token as string
}
