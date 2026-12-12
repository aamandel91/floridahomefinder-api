import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type AreaStatus = 'draft' | 'published'

export interface IRepliersFilters {
  city?: string[]
  area?: string[]
  neighborhood?: string[]
  zip?: string[]
  map?: [number, number][][]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
  maxBeds?: number
  minBaths?: number
  maxBaths?: number
  class?: string[]
  propertyType?: string[]
  status?: string[]
  sortBy?: string
}

/**
 * Admin-authored city (formerly "Area").
 *
 * The Mongoose model is registered as BOTH `City` and `Area` on the same
 * schema so existing references keep resolving, but there is exactly one
 * document per city. The collection stays `areas` so no data migration is
 * required — `City` here is the admin-managed city page, while the
 * cron-synced MLS page data lives on `MlsCity` (collection `cities`).
 */
export interface IArea extends Document {
  orgId?: mongoose.Types.ObjectId
  name: string
  slug: string
  county?: string
  description?: string
  imageUrl?: string
  guideContent?: string
  guideTitle?: string
  features: string[]
  boundary?: [number, number][][]
  excludeBoundary?: [number, number][][]
  repliersFilters: IRepliersFilters
  featured: boolean
  orderIndex: number
  status: AreaStatus
  metaTitle?: string
  metaDescription?: string
  createdAt: Date
  updatedAt: Date
}

/** Alias — the admin-managed city is the same document as a legacy Area. */
export type IAdminCity = IArea

const RepliersFiltersSchema = new Schema(
  {
    city: { type: [String], default: undefined },
    area: { type: [String], default: undefined },
    neighborhood: { type: [String], default: undefined },
    zip: { type: [String], default: undefined },
    map: { type: Schema.Types.Mixed, default: undefined },
    minPrice: { type: Number },
    maxPrice: { type: Number },
    minBeds: { type: Number },
    maxBeds: { type: Number },
    minBaths: { type: Number },
    maxBaths: { type: Number },
    class: { type: [String], default: undefined },
    propertyType: { type: [String], default: undefined },
    status: { type: [String], default: undefined },
    sortBy: { type: String },
  },
  { _id: false },
)

const AreaSchema = new Schema<IArea>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    county: { type: String },
    description: { type: String },
    imageUrl: { type: String },
    guideContent: { type: String },
    guideTitle: { type: String },
    boundary: { type: Schema.Types.Mixed },
    excludeBoundary: { type: Schema.Types.Mixed },
    features: { type: [String], default: [] },
    repliersFilters: { type: RepliersFiltersSchema, default: {} },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    metaTitle: { type: String },
    metaDescription: { type: String },
  },
  {
    timestamps: true,
    collection: 'areas',
    ...defaultSchemaOptions,
  },
)

AreaSchema.index({ slug: 1 })
AreaSchema.index({ status: 1, orderIndex: 1 })
AreaSchema.index({ featured: 1 })

/**
 * Registered once under the legacy name so both `Area` and `City` resolve to
 * the same model instance (Mongoose throws on duplicate model registration).
 */
export const AreaModel: Model<IArea> =
  (mongoose.models['Area'] as Model<IArea>) ||
  (mongoose.models['City'] as Model<IArea>) ||
  mongoose.model<IArea>('Area', AreaSchema)

/** Admin-managed city — same documents as `AreaModel`. */
export const CityModel: Model<IArea> = AreaModel

export { AreaSchema }
