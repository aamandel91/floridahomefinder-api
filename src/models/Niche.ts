import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Admin-saved niche (the {niche} in /{city}/{niche} pages).
 *
 * A document with the slug of a built-in niche (config/subTypes.ts) replaces
 * that niche; any other slug adds a new one. Deleting a document puts the
 * built-in niche back (or removes a custom one). See services/niches.ts.
 */
export interface INiche extends Document {
  slug: string
  label: string
  filterType: 'residential' | 'condo' | 'rental' | 'land'
  style?: string[]
  minPrice?: number
  waterfront?: string
  search?: string
  minLotSizeSqft?: number
  params?: Record<string, string | string[]>
  enabled: boolean
  minListings: number
  updatedAt: Date
}

const NicheSchema = new Schema<INiche>(
  {
    slug: { type: String, required: true, unique: true, maxlength: 60 },
    label: { type: String, required: true, maxlength: 80 },
    filterType: {
      type: String,
      required: true,
      enum: ['residential', 'condo', 'rental', 'land'],
    },
    style: { type: [String], default: undefined },
    minPrice: { type: Number },
    waterfront: { type: String },
    search: { type: String },
    minLotSizeSqft: { type: Number },
    params: { type: Schema.Types.Mixed },
    enabled: { type: Boolean, default: true },
    minListings: { type: Number, default: 5 },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: false, minimize: false, ...defaultSchemaOptions },
)

export const NicheModel: Model<INiche> =
  mongoose.models['Niche'] || mongoose.model<INiche>('Niche', NicheSchema)
