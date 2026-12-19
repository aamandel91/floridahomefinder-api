import './testEnv.js'
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import express from 'express'
import mongoose from 'mongoose'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { isAllowedRedirectUri } from './oauth.js'
import { resetRateLimits } from './rateLimit.js'

/**
 * Claude chat's connector flow, end to end, with the SDK's own OAuth client:
 * 401 → discovery → dynamic registration → /authorize → key form → code →
 * tokens → tools, then refresh rotation and key revocation.
 * Needs a throwaway database: MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27018
 * (skipped without it). Never point this at a real database.
 */
const URI = process.env['MCP_TEST_MONGO_URI']
const skip = !URI && 'MCP_TEST_MONGO_URI not set'
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback'

describe('isAllowedRedirectUri', () => {
  it("accepts Claude's callback and loopback, nothing else", () => {
    assert.equal(isAllowedRedirectUri(CLAUDE_CALLBACK), true)
    assert.equal(isAllowedRedirectUri('http://localhost:3118/callback'), true)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:55000/callback'), true)
    assert.equal(isAllowedRedirectUri('https://evil.example/api/mcp/auth_callback'), false)
    assert.equal(isAllowedRedirectUri('https://claude.ai.evil.example/api/mcp/auth_callback'), false)
    assert.equal(isAllowedRedirectUri('https://localhost/callback'), false)
    assert.equal(isAllowedRedirectUri('not a url'), false)
  })
})

/** Plays Claude: keeps its registration, verifier and tokens in memory. */
class ClaudeLike implements OAuthClientProvider {
  info?: OAuthClientInformationMixed
  saved?: OAuthTokens
  verifier = ''
  authUrl?: URL
  get redirectUrl() {
    return CLAUDE_CALLBACK
  }
  get clientMetadata() {
    return {
      client_name: 'Claude',
      redirect_uris: [CLAUDE_CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
  }
  clientInformation() {
    return this.info
  }
  saveClientInformation(i: OAuthClientInformationMixed) {
    this.info = i
  }
  tokens() {
    return this.saved
  }
  saveTokens(t: OAuthTokens) {
    this.saved = t
  }
  redirectToAuthorization(url: URL) {
    this.authUrl = url
  }
  saveCodeVerifier(v: string) {
    this.verifier = v
  }
  codeVerifier() {
    return this.verifier
  }
}

describe('MCP OAuth for Claude chat connectors', { skip }, () => {
  let base = ''
  let server: http.Server
  let createApiKey: typeof import('./apiKeys.js').createApiKey
  let ApiKeyModel: typeof import('../models/ApiKey.js').ApiKeyModel

  before(async () => {
    await mongoose.connect(URI!, { dbName: `mcp_oauth_test_${Date.now()}` })
    const app = express()
    server = http.createServer(app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://localhost:${(server.address() as AddressInfo).port}`
    process.env['MCP_PUBLIC_URL'] = base
    const { mcpOAuthRouter } = await import('./oauth.js')
    const mcpRouter = (await import('../routes/mcp.js')).default
    ;({ createApiKey } = await import('./apiKeys.js'))
    ;({ ApiKeyModel } = await import('../models/ApiKey.js'))
    app.use(mcpOAuthRouter())
    app.use(express.json())
    app.use('/api/mcp', mcpRouter)
  })

  after(async () => {
    await mongoose.connection.db?.dropDatabase()
    await mongoose.disconnect()
    server?.close()
  })

  /** The person's part: open the sign-in page, paste the key, get sent back with a code. */
  async function signIn(authUrl: URL, apiKey: string): Promise<{ status: number; location?: string; html: string }> {
    const page = await fetch(authUrl)
    const html = await page.text()
    assert.equal(page.status, 200, html)
    assert.match(html, /Connect to FloridaHomeFinder/)
    assert.match(html, /claude\.ai/)
    const requestId = /name="request_id" value="([^"]+)"/.exec(html)?.[1]
    assert.ok(requestId)
    const res = await fetch(`${base}/oauth/approve`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: requestId, api_key: apiKey, action: 'approve' }),
    })
    return { status: res.status, location: res.headers.get('location') ?? undefined, html: await res.text() }
  }

  async function connect(provider: ClaudeLike) {
    const client = new Client({ name: 'claude-like', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), { authProvider: provider }))
    return client
  }

  async function connectWithKey(key: string) {
    const client = new Client({ name: 'key', version: '1' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }),
    )
    return client
  }

  async function postToken(body: Record<string, string>) {
    const res = await fetch(`${base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    })
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }

  it('answers an unsigned call with 401 and a resource_metadata pointer that discovery can follow', async () => {
    const res = await fetch(`${base}/api/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(res.status, 401)
    const header = res.headers.get('www-authenticate') ?? ''
    const prmUrl = /resource_metadata="([^"]+)"/.exec(header)?.[1]
    assert.equal(prmUrl, `${base}/.well-known/oauth-protected-resource/api/mcp`)
    const prm = (await (await fetch(prmUrl!)).json()) as { resource: string; authorization_servers: string[] }
    assert.equal(prm.resource, `${base}/api/mcp`)
    const as = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>
    assert.equal(as['issuer'], prm.authorization_servers[0])
    assert.deepEqual(as['code_challenge_methods_supported'], ['S256'])
    assert.ok(String(as['registration_endpoint']).endsWith('/register'))
  })

  it('refuses to register a client that would send codes anywhere but Claude or localhost', async () => {
    const res = await fetch(`${base}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'x', redirect_uris: ['https://evil.example/cb'], token_endpoint_auth_method: 'none' }),
    })
    assert.equal(res.status, 400)
  })

  it('connects like Claude chat, with the same tools as the key itself, and survives refresh', async () => {
    resetRateLimits()
    const { plaintext } = await createApiKey('claude-chat-test', ['read'])
    const claude = new ClaudeLike()

    await assert.rejects(connect(claude), UnauthorizedError)
    assert.ok(claude.authUrl, 'Claude should be sent to /authorize')
    assert.equal(claude.authUrl!.searchParams.get('resource'), `${base}/api/mcp`)

    // A wrong key keeps the person on the page with a plain error.
    const wrong = await signIn(claude.authUrl!, 'fc_live_not_a_real_key')
    assert.equal(wrong.status, 401)
    assert.match(wrong.html, /isn&#39;t right|isn't right/)

    const ok = await signIn(claude.authUrl!, plaintext)
    assert.equal(ok.status, 303)
    const back = new URL(ok.location!)
    assert.equal(`${back.origin}${back.pathname}`, CLAUDE_CALLBACK)
    assert.equal(back.searchParams.get('state'), claude.authUrl!.searchParams.get('state'))
    const code = back.searchParams.get('code')!
    assert.ok(code)

    const transport = new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), { authProvider: claude })
    await transport.finishAuth(code)
    assert.match(claude.saved!.access_token, /^fc_oat_/)
    assert.doesNotMatch(JSON.stringify(claude.saved), new RegExp(plaintext), 'the key must never reach Claude')

    // A code works once.
    const replay = await postToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: claude.verifier,
      client_id: String(claude.info!.client_id),
      redirect_uri: CLAUDE_CALLBACK,
    })
    assert.equal(replay.status, 400)
    assert.equal(replay.json['error'], 'invalid_grant')

    const viaOAuth = await connect(claude)
    const viaKey = await connectWithKey(plaintext)
    const names = async (c: Client) => (await c.listTools()).tools.map((t) => t.name).sort()
    const oauthTools = await names(viaOAuth)
    assert.ok(oauthTools.length > 20)
    assert.deepEqual(oauthTools, await names(viaKey), 'OAuth runs with the key’s own scopes')
    await viaOAuth.close()
    await viaKey.close()

    // Refresh rotates: the new pair works, the old refresh token is used up.
    const oldRefresh = claude.saved!.refresh_token!
    const fresh = await postToken({ grant_type: 'refresh_token', refresh_token: oldRefresh, client_id: String(claude.info!.client_id) })
    assert.equal(fresh.status, 200)
    assert.match(String(fresh.json['access_token']), /^fc_oat_/)
    const reused = await postToken({ grant_type: 'refresh_token', refresh_token: oldRefresh, client_id: String(claude.info!.client_id) })
    assert.equal(reused.json['error'], 'invalid_grant')

    // Revoking the key in Admin > MCP cuts Claude off: calls 401, refresh invalid_grant.
    await ApiKeyModel.updateOne({ prefix: plaintext.slice(0, 12) }, { revokedAt: new Date() })
    const call = await fetch(`${base}/api/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${String(fresh.json['access_token'])}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(call.status, 401)
    const dead = await postToken({
      grant_type: 'refresh_token',
      refresh_token: String(fresh.json['refresh_token']),
      client_id: String(claude.info!.client_id),
    })
    assert.equal(dead.json['error'], 'invalid_grant')
  })

  it('sends Cancel back to Claude as access_denied', async () => {
    const claude = new ClaudeLike()
    await assert.rejects(connect(claude), UnauthorizedError)
    const html = await (await fetch(claude.authUrl!)).text()
    const requestId = /name="request_id" value="([^"]+)"/.exec(html)![1]!
    const res = await fetch(`${base}/oauth/approve`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: requestId, action: 'deny' }),
    })
    assert.equal(res.status, 303)
    assert.equal(new URL(res.headers.get('location')!).searchParams.get('error'), 'access_denied')
  })
})
