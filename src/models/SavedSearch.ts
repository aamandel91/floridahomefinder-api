import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IPolygonZone {
  type: 'include' | 'exclude'
  coords: number[][]
  /** Buyer/agent label shown on the map and in alert emails, e.g. "Near Mom". */
  name?: string
}

export interface IMapBounds {
  ne: [number, number]
  sw: [number, number]
}

export type SavedSearchSource = 'site' | 'crm_widget'
export type SavedSearchDeliveryMode = 'repliers' | 'site_batch' | 'site_digest'
export type SavedSearchDeliveryStatus = 'active' | 'completed' | 'paused'

export interface ISavedSearch extends Document {
  userId: mongoose.Types.ObjectId
  name: string
  filters: Record<string, unknown>
  polygons: IPolygonZone[]
  mapBounds?: IMapBounds
  alertFrequency: string
  lastAlertedAt?: Date
  newCount: number
  /** Repliers searchId when bridged; null/undefined for site-batch-only searches. */
  repliersSearchId?: number
  /** Who created this search. */
  source: SavedSearchSource
  /**
   * `repliers` — alerts via Repliers webhooks (≤100 initial matches).
   * `site_batch` — we email up to 100 matching listings per day from a snapshot.
   * `site_digest` — daily new-matches digest (pending queue; no email when empty).
   */
  deliveryMode: SavedSearchDeliveryMode
  deliveryStatus: SavedSearchDeliveryStatus
  email?: string
  suresendPersonId?: string
  repliersClientId?: number
  notes?: string
  /** Total matches when the search was created (estimate). */
  totalMatchCount?: number
  /** Hash of the search criteria, for idempotent create (client + criteria). */
  criteriaKey?: string
  /** Remaining MLS numbers to email (FIFO, 100/day). */
  pendingMlsNumbers: string[]
  /** Already emailed MLS numbers (for audit / idempotency). */
  sentMlsNumbers: string[]
  /** MLS numbers from the most recent digest email (for in-app Updates). */
  lastDigestMlsNumbers: string[]
  /** When the most recent digest email was sent. */
  lastDigestAt?: Date
  /** Last click on one of this search's emails, or criteria edit by the lead. */
  lastEngagedAt?: Date
  /** Send pace picked on the last digest run (daily … quarterly). */
  sendTier?: string
  /** Hour (Eastern, 7-21) the lead is usually active; alerts go out then (alertTiming.ts). */
  sendHour?: number
  /** Lead is browsing hard: new matches go out in the 10-minute run until then. */
  hotUntil?: Date
  /**
   * Why emails are held. `lead_stopped` = the lead clicked "Stop this alert"
   * (deliveryStatus is paused). Otherwise the SureSend stage name that holds
   * alerts (Under Contract, Closed…); cleared automatically when it changes.
   */
  pausedReason?: string
  /**
   * true = FHF built this search from the lead's browsing ("Homes picked for
   * you") and keeps updating it. Turns false for good once the lead edits it.
   */
  autoManaged?: boolean
  /** Co-buyers who clicked "Stop these copies" on this search's alerts. */
  copyStoppedEmails?: string[]
  /** Up to 10 extra addresses an agent CC'd on this search's alerts. */
  ccEmails?: string[]
  /** Agent who asked for a copy of this search's alerts. */
  agentCopyEmail?: string
  /** Agent's mobile (E.164): a text each time this search emails the lead new homes. */
  agentTextPhone?: string
  /** Auto-search: why each criterion was picked, for agents. */
  autoReasons?: string[]
  /** Auto-search: registration_page | one_listing | activity */
  autoBasis?: string
  /** Auto-search: why FHF paused it (e.g. 'saved_search'). Cleared on resume. */
  autoPausedReason?: string
  /** Auto-search: last time FHF changed the criteria (max once a day). */
  autoUpdatedAt?: Date
  /** Auto-search: past versions, newest last (max 20). */
  autoHistory?: Array<{ at: Date; filters: Record<string, unknown>; reasons: string[] }>
  /** 'agent' = an agent built it in the SureSend widget (MLS-style criteria). */
  createdBy?: 'agent'
  /** Agent who built or last edited it in the widget. */
  agentName?: string
  /** 'countryclub' = a Country Club lead: alerts are FloridaCountryClubHomes branded. */
  site?: 'countryclub'
  createdAt: Date
  updatedAt: Date
}

const SavedSearchSchema = new Schema<ISavedSearch>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    name: { type: String, required: true },
    filters: { type: Schema.Types.Mixed, required: true },
    polygons: { type: Schema.Types.Mixed, default: [] },
    mapBounds: { type: Schema.Types.Mixed },
    alertFrequency: { type: String, default: 'daily' },
    lastAlertedAt: { type: Date },
    newCount: { type: Number, default: 0 },
    repliersSearchId: { type: Number },
    source: {
      type: String,
      enum: ['site', 'crm_widget'],
      default: 'site',
    },
    deliveryMode: {
      type: String,
      enum: ['repliers', 'site_batch', 'site_digest'],
      default: 'repliers',
    },
    deliveryStatus: {
      type: String,
      enum: ['active', 'completed', 'paused'],
      default: 'active',
    },
    email: { type: String, index: true },
    suresendPersonId: { type: String },
    repliersClientId: { type: Number },
    notes: { type: String },
    totalMatchCount: { type: Number },
    criteriaKey: { type: String },
    pendingMlsNumbers: { type: [String], default: [] },
    sentMlsNumbers: { type: [String], default: [] },
    lastDigestMlsNumbers: { type: [String], default: [] },
    lastDigestAt: { type: Date },
    lastEngagedAt: { type: Date },
    sendTier: { type: String },
    sendHour: { type: Number },
    hotUntil: { type: Date },
    pausedReason: { type: String },
    autoManaged: { type: Boolean },
    copyStoppedEmails: { type: [String], default: undefined },
    ccEmails: { type: [String], default: undefined },
    agentCopyEmail: { type: String },
    agentTextPhone: { type: String },
    autoReasons: { type: [String], default: undefined },
    autoBasis: { type: String },
    autoPausedReason: { type: String },
    autoUpdatedAt: { type: Date },
    autoHistory: { type: Schema.Types.Mixed },
    createdBy: { type: String, enum: ['agent'] },
    agentName: { type: String },
    site: { type: String, enum: ['countryclub'] },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

SavedSearchSchema.index({ userId: 1 })
SavedSearchSchema.index({
  deliveryMode: 1,
  deliveryStatus: 1,
  lastAlertedAt: 1,
})
SavedSearchSchema.index({ email: 1, source: 1 })
// S-43: same client + same criteria must not create two digests/batches
// (retries / concurrent clicks). Partial so legacy docs without a key stay valid.
SavedSearchSchema.index(
  { userId: 1, deliveryMode: 1, criteriaKey: 1 },
  {
    unique: true,
    partialFilterExpression: { criteriaKey: { $type: 'string' } },
  },
)

export const SavedSearchModel: Model<ISavedSearch> =
  mongoose.models['SavedSearch'] ||
  mongoose.model<ISavedSearch>('SavedSearch', SavedSearchSchema)
