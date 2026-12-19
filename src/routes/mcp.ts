import { Router, Request, Response } from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createMcpServer } from '../mcp/server.js'
import { verifyApiKey, extractBearerToken } from '../mcp/apiKeys.js'
import { verifyMcpAccessToken, mcpResourceMetadataUrl } from '../mcp/oauth.js'
import { effectiveScopes } from '../models/ApiKey.js'
import { hit, REQUESTS_PER_MINUTE } from '../mcp/rateLimit.js'

/**
 * MCP over Streamable HTTP — mounted at /api/mcp.
 *
 * Remote MCP clients connect with either:
 *   Authorization: Bearer fc_live_...   (an MCP key: Claude Code, scripts)
 *   Authorization: Bearer fc_oat_...    (an OAuth token: Claude chat custom
 *                                         connectors, see src/mcp/oauth.ts)
 * Both run as the same MCP key, with its scopes.
 *
 * The transport runs in STATELESS mode (sessionIdGenerator: undefined): a
 * fresh server+transport pair per POST, so no session state is kept between
 * requests. This is the recommended shape for a tools-only server and works
 * behind any proxy without sticky sessions.
 */
const router = Router()

const UNAUTHORIZED = {
  jsonrpc: '2.0',
  error: { code: -32001, message: 'Unauthorized: missing, invalid or revoked MCP API key' },
  id: null,
}

router.post('/', async (req: Request, res: Response) => {
  const token = extractBearerToken(req.headers.authorization)
  const key = (await verifyApiKey(token)) ?? (await verifyMcpAccessToken(token))
  if (!key) {
    // RFC 6750 + RFC 9728: a Bearer token is expected; OAuth clients start sign-in from resource_metadata.
    res.setHeader('WWW-Authenticate', `Bearer realm="mcp", resource_metadata="${mcpResourceMetadataUrl()}"`)
    res.status(401).json(UNAUTHORIZED)
    return
  }

  const wait = hit(`req:${String(key._id)}`, REQUESTS_PER_MINUTE)
  if (wait) {
    res.setHeader('Retry-After', String(wait))
    res.status(429).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: `Rate limit: ${REQUESTS_PER_MINUTE} requests a minute per key. Wait ${wait} seconds.` },
      id: null,
    })
    return
  }

  const server = createMcpServer({ scopes: effectiveScopes(key), keyName: key.name, keyId: String(key._id) })
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })

  res.on('close', () => {
    transport.close()
    server.close()
  })

  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      })
    }
  }
})

// Stateless servers cannot support SSE streams or session teardown.
router.get('/', (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed: this MCP server is stateless (POST only)' },
    id: null,
  })
})

router.delete('/', (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed: this MCP server is stateless (POST only)' },
    id: null,
  })
})

export default router
