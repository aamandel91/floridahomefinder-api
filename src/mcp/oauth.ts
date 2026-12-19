import crypto from 'node:crypto'
import express, { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js'
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js'
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js'
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js'
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTargetError,
  InvalidTokenError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js'
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { Types } from 'mongoose'
import { ApiKeyModel, type IApiKey } from '../models/ApiKey.js'
import { McpOAuthClientModel, McpOAuthRequestModel, McpOAuthTokenModel } from '../models/McpOAuth.js'
import { verifyApiKey } from './apiKeys.js'

/**
 * OAuth 2.1 for the MCP server, so Claude chat (claude.ai, Desktop, phone)
 * can add it as a custom connector with only its URL. Claude registers itself
 * (dynamic client registration), sends the person to /authorize, and the
 * person signs in by pasting one of their MCP keys (Admin > MCP). Claude never
 * sees the key: it gets its own tokens that carry that key's scopes and stop
 * working when the key is revoked. Write tools keep the same preview/confirm
 * rules, because the server they reach is the same.
 *
 * The SDK's mcpAuthRouter serves the standard endpoints (/.well-known/...,
 * /register, /authorize, /token, /revoke) at the site root; /oauth/approve is
 * the key form's target.
 */

export const ACCESS_TOKEN_PREFIX = 'fc_oat_'
const REFRESH_TOKEN_PREFIX = 'fc_ort_'
const ACCESS_TOKEN_TTL_S = 60 * 60
const REFRESH_TOKEN_TTL_S = 90 * 24 * 60 * 60
const REQUEST_TTL_MS = 10 * 60 * 1000
const CODE_TTL_MS = 5 * 60 * 1000

/** Claude's hosted apps (web, Desktop, phone) send people back here. */
const HOSTED_CALLBACKS = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'])

/** Public origin of this API: MCP_PUBLIC_URL, else Render's own URL, else localhost. */
export function mcpPublicBaseUrl(): URL {
  const base =
    process.env['MCP_PUBLIC_URL'] || process.env['RENDER_EXTERNAL_URL'] || `http://localhost:${process.env['PORT'] || 8080}`
  return new URL(`${base.replace(/\/+$/, '')}/`)
}

export function mcpResourceUrl(): URL {
  return new URL('api/mcp', mcpPublicBaseUrl())
}

/** Where a 401 from /api/mcp points clients to start sign-in. */
export function mcpResourceMetadataUrl(): string {
  return getOAuthProtectedResourceMetadataUrl(mcpResourceUrl())
}

/** Claude's callback, or a loopback address (Claude Code and other local apps). */
export function isAllowedRedirectUri(uri: string): boolean {
  if (HOSTED_CALLBACKS.has(uri)) return true
  try {
    const u = new URL(uri)
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
const randomToken = (prefix = '') => `${prefix}${crypto.randomBytes(32).toString('hex')}`
const sameResource = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')

async function activeKey(id: Types.ObjectId | undefined): Promise<IApiKey | null> {
  if (!id) return null
  return ApiKeyModel.findOne({ _id: id, revokedAt: null })
}

/** The MCP key behind a live access token, or null. */
export async function verifyMcpAccessToken(token: string | null | undefined): Promise<IApiKey | null> {
  if (!token || !token.startsWith(ACCESS_TOKEN_PREFIX)) return null
  const row = await McpOAuthTokenModel.findOne({ tokenHash: sha256(token), kind: 'access', expiresAt: { $gt: new Date() } }).lean()
  const key = await activeKey(row?.apiKeyId)
  if (!key) return null
  ApiKeyModel.updateOne({ _id: key._id }, { lastUsedAt: new Date() }).exec().catch(() => {})
  return key
}

async function issueTokens(clientId: string, apiKeyId: Types.ObjectId, resource?: string): Promise<OAuthTokens> {
  const access = randomToken(ACCESS_TOKEN_PREFIX)
  const refresh = randomToken(REFRESH_TOKEN_PREFIX)
  const now = Date.now()
  await McpOAuthTokenModel.insertMany([
    { tokenHash: sha256(access), kind: 'access', clientId, apiKeyId, resource, expiresAt: new Date(now + ACCESS_TOKEN_TTL_S * 1000) },
    { tokenHash: sha256(refresh), kind: 'refresh', clientId, apiKeyId, resource, expiresAt: new Date(now + REFRESH_TOKEN_TTL_S * 1000) },
  ])
  return { access_token: access, token_type: 'bearer', expires_in: ACCESS_TOKEN_TTL_S, refresh_token: refresh }
}

const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId) {
    const row = await McpOAuthClientModel.findOne({ clientId }).lean()
    return row ? (row.info as unknown as OAuthClientInformationFull) : undefined
  },
  async registerClient(client) {
    const full = client as OAuthClientInformationFull
    const bad = full.redirect_uris.find((u) => !isAllowedRedirectUri(String(u)))
    if (bad) {
      throw new InvalidClientMetadataError(`redirect_uri not allowed: ${bad}. Only Claude's callback and localhost are accepted.`)
    }
    await McpOAuthClientModel.create({ clientId: full.client_id, info: full })
    return full
  },
}

export const mcpOAuthProvider: OAuthServerProvider = {
  clientsStore,

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    if (params.resource && !sameResource(params.resource.href, mcpResourceUrl().href)) {
      throw new InvalidTargetError(`Unknown resource ${params.resource.href}; use ${mcpResourceUrl().href}`)
    }
    const requestId = randomToken()
    await McpOAuthRequestModel.create({
      requestIdHash: sha256(requestId),
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state,
      resource: params.resource?.href,
      expiresAt: new Date(Date.now() + REQUEST_TTL_MS),
    })
    sendKeyPage(res, { requestId, clientName: client.client_name, redirectUri: params.redirectUri })
  },

  async challengeForAuthorizationCode(client, code) {
    const row = await McpOAuthRequestModel.findOne({
      codeHash: sha256(code),
      clientId: client.client_id,
      expiresAt: { $gt: new Date() },
    }).lean()
    if (!row) throw new InvalidGrantError('Invalid or expired authorization code')
    return row.codeChallenge
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
    const row = await McpOAuthRequestModel.findOneAndDelete({
      codeHash: sha256(code),
      clientId: client.client_id,
      expiresAt: { $gt: new Date() },
    }).lean()
    if (!row?.apiKeyId) throw new InvalidGrantError('Invalid or expired authorization code')
    if (redirectUri && redirectUri !== row.redirectUri) throw new InvalidGrantError('redirect_uri does not match')
    if (resource && row.resource && !sameResource(resource.href, row.resource)) throw new InvalidGrantError('resource does not match')
    if (!(await activeKey(row.apiKeyId))) throw new InvalidGrantError('The MCP key was revoked')
    return issueTokens(client.client_id, row.apiKeyId, row.resource)
  },

  async exchangeRefreshToken(client, refreshToken) {
    // Rotation: the old refresh token is used up here, a new one comes back.
    const row = await McpOAuthTokenModel.findOneAndDelete({
      tokenHash: sha256(refreshToken),
      kind: 'refresh',
      clientId: client.client_id,
      expiresAt: { $gt: new Date() },
    }).lean()
    if (!row) throw new InvalidGrantError('Invalid or expired refresh token')
    if (!(await activeKey(row.apiKeyId))) throw new InvalidGrantError('The MCP key was revoked')
    return issueTokens(client.client_id, row.apiKeyId, row.resource)
  },

  async verifyAccessToken(token): Promise<AuthInfo> {
    const row = await McpOAuthTokenModel.findOne({ tokenHash: sha256(token), kind: 'access', expiresAt: { $gt: new Date() } }).lean()
    const key = await activeKey(row?.apiKeyId)
    if (!row || !key) throw new InvalidTokenError('Invalid or expired access token')
    return {
      token,
      clientId: row.clientId,
      scopes: key.scopes,
      expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
      ...(row.resource ? { resource: new URL(row.resource) } : {}),
    }
  },

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    await McpOAuthTokenModel.deleteOne({ tokenHash: sha256(request.token), clientId: client.client_id })
  },
}

// ── The sign-in page ────────────────────────────────────────────────────────

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function sendKeyPage(
  res: Response,
  opts: { requestId: string; clientName?: string; redirectUri: string; error?: string },
  status = 200,
): void {
  const target = new URL(opts.redirectUri)
  const loopback = target.protocol === 'http:'
  const who = esc(opts.clientName?.trim() || 'An app')
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Connect to FloridaHomeFinder</title>
<style>
body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f6f8;color:#1a2b3c}
main{max-width:440px;margin:48px auto;padding:28px;background:#fff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.08)}
h1{font-size:22px;margin:0 0 12px}p{margin:0 0 14px}.muted{color:#5b6b7b;font-size:14px}
label{display:block;font-weight:600;margin:18px 0 6px}
input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c5cfd9;border-radius:8px;font:15px ui-monospace,Menlo,monospace}
.err{background:#fdecea;color:#8a1c12;padding:10px 12px;border-radius:8px;margin:0 0 14px}
.warn{background:#fff6e0;color:#6b4a00;padding:10px 12px;border-radius:8px;margin:0 0 14px;font-size:14px}
.row{display:flex;flex-direction:row-reverse;gap:10px;margin-top:20px}button{flex:1;padding:12px;border-radius:8px;font-size:16px;font-weight:600;cursor:pointer}
.go{background:#0b5cad;color:#fff;border:0}.no{background:#fff;color:#1a2b3c;border:1px solid #c5cfd9}
</style></head><body><main>
<h1>Connect to FloridaHomeFinder</h1>
<p><strong>${who}</strong> wants to use your FloridaHomeFinder admin tools. When you connect, you go back to <strong>${esc(target.host)}</strong>.</p>
${loopback ? '<p class="warn">This goes back to a program on this computer. Only continue if you just started it yourself, such as Claude Code.</p>' : ''}
${opts.error ? `<p class="err">${esc(opts.error)}</p>` : ''}
<form method="post" action="/oauth/approve" autocomplete="off">
<input type="hidden" name="request_id" value="${esc(opts.requestId)}">
<label for="api_key">MCP key</label>
<input id="api_key" name="api_key" type="password" placeholder="fc_live_..." spellcheck="false" autofocus>
<p class="muted" style="margin-top:8px">Make one in Admin &gt; MCP. It gets the same access as the key, and changes still show a preview and wait for your OK. The key stays here: it isn't sent to ${who}.</p>
<!-- Connect comes first so Enter in the key box connects; row-reverse puts it on the right. -->
<div class="row"><button class="go" type="submit" name="action" value="approve">Connect</button><button class="no" type="submit" name="action" value="deny">Cancel</button></div>
</form></main></body></html>`
  res
    .status(status)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    })
    .send(html)
}

function sendExpiredPage(res: Response): void {
  res
    .status(400)
    .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    .send(
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link expired</title></head>' +
        '<body style="font:16px system-ui,sans-serif;max-width:440px;margin:48px auto;padding:0 20px"><h1 style="font-size:22px">This sign-in link expired</h1>' +
        '<p>Go back to Claude and click Connect again.</p></body></html>',
    )
}

function redirectWith(res: Response, redirectUri: string, params: Record<string, string | undefined>): void {
  const url = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v)
  res.redirect(303, url.href)
}

async function approve(req: Request, res: Response): Promise<void> {
  const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id : ''
  const pending = requestId
    ? await McpOAuthRequestModel.findOne({ requestIdHash: sha256(requestId), codeHash: null, expiresAt: { $gt: new Date() } })
    : null
  if (!pending) {
    sendExpiredPage(res)
    return
  }

  if (req.body?.action === 'deny') {
    await McpOAuthRequestModel.deleteOne({ _id: pending._id })
    redirectWith(res, pending.redirectUri, { error: 'access_denied', error_description: 'The person cancelled', state: pending.state })
    return
  }

  const client = await clientsStore.getClient(pending.clientId)
  const key = await verifyApiKey(typeof req.body?.api_key === 'string' ? req.body.api_key : '')
  if (!key) {
    sendKeyPage(
      res,
      {
        requestId,
        clientName: client?.client_name,
        redirectUri: pending.redirectUri,
        error: "That key isn't right, or it was revoked. Copy it again from Admin > MCP.",
      },
      401,
    )
    return
  }

  const code = randomToken()
  const updated = await McpOAuthRequestModel.updateOne(
    { _id: pending._id, codeHash: null },
    { codeHash: sha256(code), apiKeyId: key._id, expiresAt: new Date(Date.now() + CODE_TTL_MS) },
  )
  if (updated.modifiedCount !== 1) {
    sendExpiredPage(res)
    return
  }
  redirectWith(res, pending.redirectUri, { code, state: pending.state })
}

/** Mount at the app root, before CORS and the global body parsers. */
export function mcpOAuthRouter(): Router {
  const router = Router()
  router.use(
    mcpAuthRouter({
      provider: mcpOAuthProvider,
      issuerUrl: mcpPublicBaseUrl(),
      resourceServerUrl: mcpResourceUrl(),
      resourceName: 'FloridaHomeFinder admin',
      // Claude keeps one registration per connection; don't let it expire.
      clientRegistrationOptions: { clientSecretExpirySeconds: 0 },
    }),
  )
  router.post(
    '/oauth/approve',
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false }),
    express.urlencoded({ extended: false }),
    (req, res, next) => {
      approve(req, res).catch(next)
    },
  )
  return router
}
