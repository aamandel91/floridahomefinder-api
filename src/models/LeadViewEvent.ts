import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Append-only listing-view log — one document per logged-in property view.
 *
 * This is the single source of truth for view-based lead rules:
 *   - Item 3 repeat views (same listing, per day)
 *   - "Specific Home Interest" (same listing 10+ in 7 days)
 *   - "Browsing New Area" (3+ listings in a zip never viewed before, 60 days)
 *   - "Viewing Rentals" (forRent views)
 *
 * Rules look back at most 60 days; the 180-day TTL keeps "never viewed
 * before" meaningful while bounding the collection.
 */
export interface ILeadViewEvent extends Document {
  userId: mongoose.Types.ObjectId
  email: string
  mlsNumber: string
  /** Zip code of the viewed listing, when the client reported it. */
  zip?: string
  /** true = rental listing, false = for sale. */
  forRent: boolean
  /** Human-readable label ("123 Main St, City") for notes. */
  label?: string
  /** Repliers AI overall quality of the (active) listing, when the client sent it. */
  condition?: string
  /** YYYY-MM-DD in America/New_York — the site's market timezone. */
  day: string
  viewedAt: Date
  createdAt: Date
  updatedAt: Date
}

const LeadViewEventSchema = new Schema<ILeadViewEvent>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    mlsNumber: { type: String, required: true },
    zip: { type: String },
    forRent: { type: Boolean, default: false },
    label: { type: String },
    condition: { type: String },
    day: { type: String, required: true },
    viewedAt: { type: Date, required: true, default: Date.now },
  },
  {
    timestamps: true,
    collection: 'lead_view_events',
    ...defaultSchemaOptions,
  },
)

LeadViewEventSchema.index({ userId: 1, viewedAt: -1 })
LeadViewEventSchema.index({ userId: 1, mlsNumber: 1, viewedAt: -1 })
LeadViewEventSchema.index({ userId: 1, zip: 1, viewedAt: -1 })
LeadViewEventSchema.index({ userId: 1, mlsNumber: 1, day: 1 })
// Who viewed one listing (MCP listing_prospects / seller_report).
LeadViewEventSchema.index({ mlsNumber: 1, viewedAt: -1 })
LeadViewEventSchema.index(
  { viewedAt: 1 },
  { expireAfterSeconds: 180 * 24 * 60 * 60 },
)

export const LeadViewEventModel: Model<ILeadViewEvent> =
  mongoose.models['LeadViewEvent'] ||
  mongoose.model<ILeadViewEvent>('LeadViewEvent', LeadViewEventSchema)
