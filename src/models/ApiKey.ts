import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/** read: listings, settings, content. write: change them (preview + confirm). leads: lead names, contacts, activity. */
export type ApiKeyScope = 'read' | 'write' | 'leads'
export const API_KEY_SCOPES: ApiKeyScope[] = ['read', 'write', 'leads']

/** Keys made since the "leads" scope existed carry scopesVersion 2. */
export const SCOPES_VERSION = 2

/**
 * Keys made before the "leads" scope existed (no scopesVersion) could already
 * read leads (list_leads, who_to_call). They keep that access.
 */
export function effectiveScopes(key: { scopes: ApiKeyScope[]; scopesVersion?: number }): ApiKeyScope[] {
  const scopes = [...key.scopes]
  const legacy = !key.scopesVersion || key.scopesVersion < SCOPES_VERSION
  if (legacy && scopes.includes('read') && !scopes.includes('leads')) scopes.push('leads')
  return scopes
}

export interface IApiKey extends Document {
  /** Human label, e.g. "claude-desktop-pavel" */
  name: string
  /** SHA-256 hex digest of the plaintext key. Plaintext is never stored. */
  keyHash: string
  /** First 12 chars of the plaintext key, for identification in lists. */
  prefix: string
  scopes: ApiKeyScope[]
  /** SCOPES_VERSION when made; missing on keys made before the leads scope. */
  scopesVersion?: number
  createdBy?: string
  lastUsedAt?: Date
  revokedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

const ApiKeySchema = new Schema<IApiKey>(
  {
    name: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    prefix: { type: String, required: true },
    scopes: { type: [String], enum: API_KEY_SCOPES, default: ['read', 'write', 'leads'] },
    scopesVersion: { type: Number },
    createdBy: { type: String },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

export const ApiKeyModel: Model<IApiKey> =
  mongoose.models['ApiKey'] || mongoose.model<IApiKey>('ApiKey', ApiKeySchema)
