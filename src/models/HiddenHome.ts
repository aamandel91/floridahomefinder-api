import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * "Not for me": a home a visitor hid. Keyed by the browser's anonymous
 * visitor id (like browse_events), so it works before sign-up and reaches the
 * lead through SiteUser.browseVisitorIds after. The listing facts kept here
 * let the auto-search learn from the reason without a listing lookup.
 */
export const HIDE_REASONS = ['price', 'location', 'size', 'condition', 'fees', 'other'] as const
export type HideReason = (typeof HIDE_REASONS)[number]

export interface IHiddenHome extends Document {
  visitorId: string
  mlsNumber: string
  reason?: HideReason
  price?: number
  sqft?: number
  beds?: number
  city?: string
  neighborhood?: string
  zip?: string
  address?: string
  hiddenAt: Date
}

const HiddenHomeSchema = new Schema<IHiddenHome>(
  {
    visitorId: { type: String, required: true },
    mlsNumber: { type: String, required: true },
    reason: { type: String, enum: HIDE_REASONS },
    price: { type: Number },
    sqft: { type: Number },
    beds: { type: Number },
    city: { type: String },
    neighborhood: { type: String },
    zip: { type: String },
    address: { type: String },
    hiddenAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'hidden_homes', ...defaultSchemaOptions },
)

HiddenHomeSchema.index({ visitorId: 1, mlsNumber: 1 }, { unique: true })

export const HiddenHomeModel: Model<IHiddenHome> =
  mongoose.models['HiddenHome'] || mongoose.model<IHiddenHome>('HiddenHome', HiddenHomeSchema)
