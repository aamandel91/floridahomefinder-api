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
  /** Secret for the "shop together" invite link (/favorites/join/<token>). */
  coBuyerInviteToken?: string
  /** Linked co-buyers: each side sees the other's favorites and notes. */
  coBuyerIds: mongoose.Types.ObjectId[]
  /** Browser visitor ids seen signed in as this user (auto-search history). */
  browseVisitorIds: string[]
  /** Set when the lead edits or deletes their auto-search: FHF stops making one. */
  autoSearchOptOut?: boolean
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
    coBuyerInviteToken: { type: String },
    coBuyerIds: { type: [Schema.Types.ObjectId], ref: 'SiteUser', default: [] },
    browseVisitorIds: { type: [String], default: [] },
    autoSearchOptOut: { type: Boolean },
  },
  {
    timestamps: true,
    collection: 'site_users',
    ...defaultSchemaOptions,
  },
)

SiteUserSchema.index({ repliersClientId: 1 })
SiteUserSchema.index({ browseVisitorIds: 1 })
SiteUserSchema.index({ coBuyerInviteToken: 1 }, { unique: true, sparse: true })

export const SiteUserModel: Model<ISiteUser> =
  mongoose.models['SiteUser'] || mongoose.model<ISiteUser>('SiteUser', SiteUserSchema)
