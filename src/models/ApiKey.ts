import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type ApiKeyScope = 'read' | 'write'
export const API_KEY_SCOPES: ApiKeyScope[] = ['read', 'write']

export interface IApiKey extends Document {
  /** Human label, e.g. "claude-desktop-pavel" */
  name: string
  /** SHA-256 hex digest of the plaintext key. Plaintext is never stored. */
  keyHash: string
  /** First 12 chars of the plaintext key, for identification in lists. */
  prefix: string
  scopes: ApiKeyScope[]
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
    scopes: { type: [String], enum: API_KEY_SCOPES, default: ['read', 'write'] },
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
