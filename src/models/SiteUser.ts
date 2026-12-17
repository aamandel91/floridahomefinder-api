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
  /** The lead edited, stopped or deleted their auto-search: FHF stops making one. */
  autoSearchOptOut?: boolean
  /**
   * The lead stopped or deleted one of their own saved searches: keep the
   * auto-search paused even when no saved search is left (SOW Phase 2).
   */
  autoSearchHeld?: boolean
  /** The page the lead registered on (latest browse event at sign-up). */
  autoSearchSeed?: Record<string, unknown>
  /** The buyer clicked "Stop saved-home alerts" (price drop / under contract emails). */
  savedHomeAlertsOff?: boolean
  /** The buyer clicked "Stop open house emails" (Friday open house email). */
  openHouseEmailsOff?: boolean
  /** Last time the scheduled open house run handled this buyer (one email per run day). */
  openHouseEmailCheckedAt?: Date
  /** "Unsubscribe from all": no marketing email of any kind. */
  emailOptOut?: boolean
  /** "Email me when homes here sell" sign-ups (city, ZIP or neighborhood). See services/soldAlerts.ts. */
  soldAlerts: unknown[]
  /** The owner clicked "Stop sold-home emails". */
  soldAlertsOff?: boolean
  /** Last time the scheduled sold homes run handled this owner (one email per run day). */
  soldAlertsCheckedAt?: Date
  /** Saved-search text alerts: the buyer's own opt-in (exact wording kept). */
  smsAlerts?: { phone: string; consentText: string; consentAt: Date; ip?: string; optedOutAt?: Date }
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
    autoSearchHeld: { type: Boolean },
    autoSearchSeed: { type: Schema.Types.Mixed },
    savedHomeAlertsOff: { type: Boolean },
    openHouseEmailsOff: { type: Boolean },
    openHouseEmailCheckedAt: { type: Date },
    emailOptOut: { type: Boolean },
    soldAlerts: { type: [Schema.Types.Mixed], default: [] },
    soldAlertsOff: { type: Boolean },
    soldAlertsCheckedAt: { type: Date },
    smsAlerts: {
      type: new Schema(
        {
          phone: { type: String, required: true },
          consentText: { type: String, required: true },
          consentAt: { type: Date, required: true },
          ip: { type: String },
          optedOutAt: { type: Date },
        },
        { _id: false },
      ),
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'site_users',
    ...defaultSchemaOptions,
  },
)

SiteUserSchema.index({ repliersClientId: 1 })
// Who saved one listing (MCP listing_prospects / seller_report).
SiteUserSchema.index({ 'favorites.mlsNumber': 1 })
SiteUserSchema.index({ browseVisitorIds: 1 })
SiteUserSchema.index({ coBuyerInviteToken: 1 }, { unique: true, sparse: true })

export const SiteUserModel: Model<ISiteUser> =
  mongoose.models['SiteUser'] || mongoose.model<ISiteUser>('SiteUser', SiteUserSchema)
