import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'

/**
 * Verifies Google ID tokens (the `credential` string returned by the Google
 * Identity Services button / One Tap on the frontend) directly on the
 * backend. The browser completes the Google flow on the frontend origin and
 * POSTs the raw credential here — this module checks the signature against
 * Google's published JWKS, plus issuer, audience and expiry, so no trust is
 * placed in anything the client claims.
 */

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com'])
const MAX_JWKS_AGE_MS = 24 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

type GoogleJwk = crypto.JsonWebKey & { kid?: string }

let jwksCache: { keys: GoogleJwk[]; expiresAt: number } | null = null

async function fetchGoogleKeys(): Promise<GoogleJwk[]> {
  const res = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Google JWKS fetch failed: HTTP ${res.status}`)
  const body = (await res.json()) as { keys?: GoogleJwk[] }
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('Google JWKS response contained no keys')
  }
  // Respect Google's Cache-Control max-age for key rotation, capped at 24h.
  const maxAgeMatch = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '')
  const ttl = Math.min(Number(maxAgeMatch?.[1]) * 1000 || MAX_JWKS_AGE_MS, MAX_JWKS_AGE_MS)
  jwksCache = { keys: body.keys, expiresAt: Date.now() + ttl }
  return body.keys
}

async function getGoogleKeys(): Promise<GoogleJwk[]> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys
  return fetchGoogleKeys()
}

export interface VerifiedGoogleIdentity {
  email: string
  emailVerified: boolean
  name?: string
  givenName?: string
  familyName?: string
  picture?: string
  /** Google's stable user id (`sub`). */
  subject: string
}

/**
 * Verify a Google ID token for our OAuth client. Throws on any signature,
 * issuer, audience or expiry problem — callers must treat a throw as a
 * failed sign-in, not as a server error.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
): Promise<VerifiedGoogleIdentity> {
  if (!clientId) {
    throw new Error('Google sign-in is not configured on the server (missing client id)')
  }

  const decoded = jwt.decode(idToken, { complete: true })
  const kid = decoded?.header?.kid
  if (!kid || decoded?.header?.alg !== 'RS256') {
    throw new Error('Malformed Google ID token')
  }

  let keys = await getGoogleKeys()
  let jwk = keys.find((k) => k.kid === kid)
  if (!jwk) {
    // Signing key may have rotated since we cached — refresh once.
    keys = await fetchGoogleKeys()
    jwk = keys.find((k) => k.kid === kid)
    if (!jwk) throw new Error('Unrecognised Google signing key')
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' })
  // jwt.verify checks the signature, `aud` against our client id, and `exp`.
  const payload = jwt.verify(idToken, publicKey, {
    algorithms: ['RS256'],
    audience: clientId,
  }) as jwt.JwtPayload

  if (!payload.iss || !GOOGLE_ISSUERS.has(payload.iss)) {
    throw new Error('Google ID token has an unexpected issuer')
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  if (!email) throw new Error('Google ID token carried no email claim')

  return {
    email,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name: typeof payload.name === 'string' ? payload.name : undefined,
    givenName: typeof payload.given_name === 'string' ? payload.given_name : undefined,
    familyName: typeof payload.family_name === 'string' ? payload.family_name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    subject: String(payload.sub || ''),
  }
}
