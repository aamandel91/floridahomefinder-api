import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Anonymous browsing log for the auto-search ("Homes picked for you").
 *
 * One document per (visitor, listing or area page, day); `count` grows with
 * repeat views that day. visitorId is the random browser id the site already
 * uses for "also viewed" — nothing here names a person. When a visitor signs
 * in, their visitorId is added to SiteUser.browseVisitorIds, which is how this
 * history (from before and after sign-up) reaches the lead's profile.
 */
export type BrowseEventKind = 'listing' | 'area' | 'search'

export interface IBrowseEvent extends Document {
  visitorId: string
  kind: BrowseEventKind
  /** MLS number; `city|neighborhood|zip|niche` for area pages; filter key for searches. */
  key: string
  /** YYYY-MM-DD in America/New_York. */
  day: string
  count: number
  lastAt: Date
  price?: number
  beds?: number
  baths?: number
  /** 'house' | 'condo' | 'townhouse' | 'villa' | 'other' */
  homeType?: string
  waterfront?: boolean
  pool?: boolean
  gated?: boolean
  golf?: boolean
  membership?: boolean
  senior?: boolean
  city?: string
  neighborhood?: string
  zip?: string
  niche?: string
  /** Search pages: the filters the lead searched with. */
  cities?: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
}

const BrowseEventSchema = new Schema<IBrowseEvent>(
  {
    visitorId: { type: String, required: true },
    kind: { type: String, enum: ['listing', 'area', 'search'], required: true },
    key: { type: String, required: true },
    day: { type: String, required: true },
    count: { type: Number, default: 1 },
    lastAt: { type: Date, required: true, default: Date.now },
    price: { type: Number },
    beds: { type: Number },
    baths: { type: Number },
    homeType: { type: String },
    waterfront: { type: Boolean },
    pool: { type: Boolean },
    gated: { type: Boolean },
    golf: { type: Boolean },
    membership: { type: Boolean },
    senior: { type: Boolean },
    city: { type: String },
    neighborhood: { type: String },
    zip: { type: String },
    niche: { type: String },
    cities: { type: [String], default: undefined },
    minPrice: { type: Number },
    maxPrice: { type: Number },
    minBeds: { type: Number },
  },
  { collection: 'browse_events', ...defaultSchemaOptions },
)

BrowseEventSchema.index({ visitorId: 1, kind: 1, key: 1, day: 1 }, { unique: true })
BrowseEventSchema.index({ visitorId: 1, lastAt: -1 })
BrowseEventSchema.index({ lastAt: 1 }, { expireAfterSeconds: 120 * 24 * 60 * 60 })

export const BrowseEventModel: Model<IBrowseEvent> =
  mongoose.models['BrowseEvent'] ||
  mongoose.model<IBrowseEvent>('BrowseEvent', BrowseEventSchema)
