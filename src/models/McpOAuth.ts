import mongoose, { Schema, Model, Types } from 'mongoose'

/**
 * OAuth for the MCP server (src/mcp/oauth.ts), so Claude chat custom
 * connectors (URL only, no headers) can connect. Every token stands for one
 * MCP API key: it gets that key's scopes and dies when the key is revoked.
 * Codes and tokens are stored as SHA-256 digests only.
 */

/** A client Claude registered for itself (dynamic client registration). */
export interface IMcpOAuthClient {
  clientId: string
  /** The full registration answer (OAuthClientInformationFull). */
  info: Record<string, unknown>
  createdAt: Date
}

const McpOAuthClientSchema = new Schema<IMcpOAuthClient>(
  {
    clientId: { type: String, required: true, unique: true },
    info: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

/**
 * One sign-in: made when Claude opens /authorize (requestIdHash), approved
 * when the person enters a key (codeHash + apiKeyId), deleted when Claude
 * swaps the code for tokens. Lives 10 minutes.
 */
export interface IMcpOAuthRequest {
  requestIdHash: string
  codeHash?: string
  clientId: string
  redirectUri: string
  codeChallenge: string
  state?: string
  resource?: string
  apiKeyId?: Types.ObjectId
  expiresAt: Date
}

const McpOAuthRequestSchema = new Schema<IMcpOAuthRequest>({
  requestIdHash: { type: String, required: true, unique: true },
  codeHash: { type: String, index: { unique: true, sparse: true } },
  clientId: { type: String, required: true },
  redirectUri: { type: String, required: true },
  codeChallenge: { type: String, required: true },
  state: { type: String },
  resource: { type: String },
  apiKeyId: { type: Schema.Types.ObjectId },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
})

export type McpOAuthTokenKind = 'access' | 'refresh'

export interface IMcpOAuthToken {
  tokenHash: string
  kind: McpOAuthTokenKind
  clientId: string
  apiKeyId: Types.ObjectId
  resource?: string
  expiresAt: Date
}

const McpOAuthTokenSchema = new Schema<IMcpOAuthToken>(
  {
    tokenHash: { type: String, required: true, unique: true },
    kind: { type: String, enum: ['access', 'refresh'], required: true },
    clientId: { type: String, required: true },
    apiKeyId: { type: Schema.Types.ObjectId, required: true, index: true },
    resource: { type: String },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

export const McpOAuthClientModel: Model<IMcpOAuthClient> =
  mongoose.models['McpOAuthClient'] || mongoose.model<IMcpOAuthClient>('McpOAuthClient', McpOAuthClientSchema, 'mcp_oauth_clients')

export const McpOAuthRequestModel: Model<IMcpOAuthRequest> =
  mongoose.models['McpOAuthRequest'] || mongoose.model<IMcpOAuthRequest>('McpOAuthRequest', McpOAuthRequestSchema, 'mcp_oauth_requests')

export const McpOAuthTokenModel: Model<IMcpOAuthToken> =
  mongoose.models['McpOAuthToken'] || mongoose.model<IMcpOAuthToken>('McpOAuthToken', McpOAuthTokenSchema, 'mcp_oauth_tokens')
