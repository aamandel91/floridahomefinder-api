import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ISiteUser extends Document {
  email: string
  name?: string
  phone?: string
  /** Call/text preference chosen on the registration phone step (item 29). */
  contactPreference?: 'call' | 'text'
  /** How the account was created: 'email' | 'google' | 'facebook'. */
  authProvider?: string
  passwordHash?: string
  passwordChangedAt?: Date
  passwordResetTokenHash?: string
  passwordResetExpires?: Date
  favorites: unknown[]
  searchHistory: unknown[]
  repliersClientId?: number
  /** Last time a "Website Return Visit" CRM activity fired for this user (24h dedupe). */
  lastReturnVisitAt?: Date
  /**
   * Last recorded on-site activity (login, listing view, favorite) — the
   * baseline for the "Reengaged Buyer" 14-day-quiet rule.
   */
  lastActivityAt?: Date
  createdAt: Date
  updatedAt: Date
}

const SiteUserSchema = new Schema<ISiteUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    name: { type: String },
    phone: { type: String },
    contactPreference: { type: String, enum: ['call', 'text'] },
    authProvider: { type: String },
    passwordHash: { type: String },
    passwordChangedAt: { type: Date },
    passwordResetTokenHash: { type: String },
    passwordResetExpires: { type: Date },
    favorites: { type: [Schema.Types.Mixed], default: [] },
    searchHistory: { type: [Schema.Types.Mixed], default: [] },
    repliersClientId: { type: Number },
    lastReturnVisitAt: { type: Date },
    lastActivityAt: { type: Date },
  },
  {
    timestamps: true,
    collection: 'site_users',
    ...defaultSchemaOptions,
  },
)

SiteUserSchema.index({ repliersClientId: 1 })

export const SiteUserModel: Model<ISiteUser> =
  mongoose.models['SiteUser'] || mongoose.model<ISiteUser>('SiteUser', SiteUserSchema)
