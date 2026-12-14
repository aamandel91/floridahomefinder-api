import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IMagicLink extends Document {
  token: string
  userId: mongoose.Types.ObjectId
  purpose: string
  destinationPath?: string
  expiresAt: Date
  usedAt?: Date
  invalidatedAt?: Date
  /** Email sign-in links (every link in one email): many clicks until expiry. */
  reusable?: boolean
  createdAt: Date
}

const MagicLinkSchema = new Schema<IMagicLink>(
  {
    token: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    purpose: { type: String, required: true, maxlength: 64 },
    destinationPath: { type: String, maxlength: 512 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    invalidatedAt: { type: Date },
    reusable: { type: Boolean },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

MagicLinkSchema.index({ token: 1 })
MagicLinkSchema.index({ userId: 1 })

export const MagicLinkModel: Model<IMagicLink> =
  mongoose.models['MagicLink'] ||
  mongoose.model<IMagicLink>('MagicLink', MagicLinkSchema)
