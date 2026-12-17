import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ApiKeyModel, API_KEY_SCOPES, type ApiKeyScope } from '../../models/ApiKey.js'
import { createApiKey } from '../apiKeys.js'
import type { McpContext } from '../context.js'
import { jsonResult, assertWrite, type McpAuth } from './helpers.js'

export function registerKeyTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'list_api_keys',
    {
      title: 'List MCP API keys',
      description:
        'Lists MCP API keys (name, prefix, scopes, usage). Plaintext keys are never stored ' +
        'and cannot be recovered — only revoked and re-created.',
    },
    async () => {
      const keys = await ApiKeyModel.find()
        .select('name prefix scopes createdBy lastUsedAt revokedAt createdAt')
        .sort({ createdAt: -1 })
        .lean()
      return jsonResult({ count: keys.length, keys })
    },
  )

  server.registerTool(
    'create_api_key',
    {
      title: 'Create MCP API key',
      description:
        'Mints a new MCP API key. The plaintext key is returned ONCE in this response — copy ' +
        'it immediately; it cannot be retrieved later.',
      inputSchema: {
        name: z.string().min(2).describe('Human label, e.g. "claude-desktop-laptop"'),
        scopes: z.array(z.enum(API_KEY_SCOPES as [ApiKeyScope, ...ApiKeyScope[]])).optional()
          .describe('Defaults to the scopes of the key making it. Use ["read"] for a read-only key; add "leads" to read lead contacts and activity.'),
      },
    },
    async ({ name, scopes }) => {
      assertWrite(auth)
      const wanted = scopes?.length ? Array.from(new Set(scopes)) : auth.scopes
      const extra = wanted.filter((s) => !auth.scopes.includes(s))
      if (extra.length) throw new Error(`This key can't make a key with scopes it doesn't have: ${extra.join(', ')}`)
      const { doc, plaintext } = await createApiKey(name, wanted, `mcp:${auth.keyName ?? 'api-key'}`)
      return jsonResult({
        id: String(doc._id),
        name: doc.name,
        prefix: doc.prefix,
        scopes: doc.scopes,
        plaintext_key: plaintext,
        warning: 'Store this key now — it is shown only once.',
      })
    },
  )

  server.registerTool(
    'revoke_api_key',
    {
      title: 'Revoke MCP API key',
      description:
        'Revokes a key by id or prefix. Revocation is immediate. You cannot revoke the key ' +
        'currently in use for this connection.',
      inputSchema: { id_or_prefix: z.string() },
    },
    async ({ id_or_prefix }) => {
      assertWrite(auth)
      const matches = await ApiKeyModel.find({
        $or: [
          ...(id_or_prefix.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: id_or_prefix } as Record<string, unknown>] : []),
          { prefix: id_or_prefix } as Record<string, unknown>,
        ],
      }).limit(2)
      if (!matches.length) throw new Error('API key not found')
      if (matches.length > 1) throw new Error('More than one key has this prefix; use the key id from list_api_keys')
      const doc = matches[0]!
      if (auth.keyId ? String(doc._id) === auth.keyId : doc.name === auth.keyName) {
        throw new Error('Refusing to revoke the key used for this connection')
      }
      if (doc.revokedAt) return jsonResult({ success: true, alreadyRevoked: true, revoked: { name: doc.name, prefix: doc.prefix } })
      doc.revokedAt = new Date()
      await doc.save()
      return jsonResult({ success: true, revoked: { name: doc.name, prefix: doc.prefix } })
    },
  )
}
