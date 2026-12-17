import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { getMcpContext } from './context.js'
import type { McpAuth } from './tools/helpers.js'
import { registerSettingsTools } from './tools/settings.js'
import { registerContentTools } from './tools/content.js'
import { registerSeoTools } from './tools/seo.js'
import { registerSubdivisionTools } from './tools/subdivisions.js'
import { registerLeadTools } from './tools/leads.js'
import { registerKeyTools } from './tools/keys.js'
import { registerListingTools } from './tools/listings.js'
import { registerCmaTools } from './tools/cma.js'
import { registerPublicRecordTools } from './tools/publicRecord.js'
import { registerLeadIntelligenceTools } from './tools/leadIntelligence.js'
import { registerOpenHouseTools } from './tools/openHouse.js'
import type { ApiKeyScope } from '../models/ApiKey.js'

export interface CreateMcpServerOptions {
  scopes: ApiKeyScope[]
  keyName?: string
  /** Set true when running over stdio (logger must not write to stdout). */
  logToStderr?: boolean
}

/**
 * Builds a fresh McpServer for one authenticated connection.
 * A new instance is created per HTTP request (stateless transport) and once
 * per process for stdio.
 */
export function createMcpServer(opts: CreateMcpServerOptions): McpServer {
  const ctx = getMcpContext({ logToStderr: opts.logToStderr })
  const auth: McpAuth = { scopes: opts.scopes, keyName: opts.keyName }

  const server = new McpServer({
    name: 'floridahomefinder-admin',
    version: '1.0.0',
  })

  registerSettingsTools(server, ctx, auth)
  registerContentTools(server, ctx, auth)
  registerSeoTools(server, ctx, auth)
  registerSubdivisionTools(server, ctx, auth)
  registerListingTools(server, ctx, auth)
  registerCmaTools(server, ctx, auth)
  registerPublicRecordTools(server, ctx, auth)
  registerLeadTools(server, ctx, auth)
  registerLeadIntelligenceTools(server, ctx, auth)
  registerOpenHouseTools(server, ctx, auth)
  registerKeyTools(server, ctx, auth)

  return server
}
