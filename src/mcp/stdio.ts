import './stdioGuard.js' // must stay first — redirects console.* to stderr
import 'dotenv/config'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import config from '../config.js'
import { connectDB } from '../providers/db.js'
import { verifyApiKey, API_KEY_ENV_VAR } from './apiKeys.js'
import { effectiveScopes } from '../models/ApiKey.js'
import { createMcpServer } from './server.js'

/**
 * MCP server over stdio — the transport Claude Desktop uses for local servers.
 *
 * Auth: the API key is passed via the MCP_API_KEY env var and verified against
 * the ApiKey collection (same keys as the HTTP transport), so revoking a key
 * disables both paths.
 *
 * Run:  npm run mcp
 */
async function main(): Promise<void> {
  const plaintext = process.env[API_KEY_ENV_VAR]
  if (!plaintext) {
    console.error(
      `[MCP] ${API_KEY_ENV_VAR} is not set. Create a key first:\n` +
        `      npm run mcp:create-key -- --name "claude-desktop"`,
    )
    process.exit(1)
  }

  await connectDB(config)

  const key = await verifyApiKey(plaintext)
  if (!key) {
    console.error(`[MCP] ${API_KEY_ENV_VAR} is invalid or revoked.`)
    process.exit(1)
  }

  const scopes = effectiveScopes(key)
  const server = createMcpServer({
    scopes,
    keyName: key.name,
    keyId: String(key._id),
    logToStderr: true,
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error(`[MCP] floridahomefinder-admin ready on stdio (key: ${key.name}, scopes: ${scopes.join(',')})`)
}

main().catch((err) => {
  console.error('[MCP] Fatal startup error:', err)
  process.exit(1)
})
