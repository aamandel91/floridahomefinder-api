import crypto from 'node:crypto'
import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

// ─── Sample listing sub-document ─────────────────────────────────────────────

export interface ISampleListing {
  mlsNumber?: string
  address: string
  price: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  daysOnMarket?: number
  soldDate?: string
  listDate?: string
  status: string
  photoUrl?: string
  photoUrls?: string[]
  lat?: number
  long?: number
  pricePerSqft?: number
}

// ─── Filters sub-document ─────────────────────────────────────────────────────

export interface IMarketFilters {
  label: string
  slug?: string
  city?: string[]
  zip?: string[]
  area?: string[]
  neighborhood?: string[]
  locationId?: string[]
  style?: string[]
  propertyClass?: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
  maxBeds?: number
  minBaths?: number
  maxBaths?: number
  minSqft?: number
  maxSqft?: number
  minYearBuilt?: number
  maxYearBuilt?: number
}

// ─── Main document ────────────────────────────────────────────────────────────

export type MarketReportKind = 'report' | 'comparison'

export interface IMarketReport extends Document {
  token: string
  kind: MarketReportKind
  /** For single reports */
  filters?: IMarketFilters
  /** For comparison reports */
  filtersA?: IMarketFilters
  filtersB?: IMarketFilters
  /** Full result JSON (stored as mixed/object to avoid schema churn). */
  result: Record<string, unknown>
  createdBy?: string
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

// ─── Schemas ──────────────────────────────────────────────────────────────────

const FiltersSchema = new Schema<IMarketFilters>(
  {
    label: String,
    slug: String,
    city: [String],
    zip: [String],
    area: [String],
    neighborhood: [String],
    locationId: [String],
    style: [String],
    propertyClass: [String],
    minPrice: Number,
    maxPrice: Number,
    minBeds: Number,
    maxBeds: Number,
    minBaths: Number,
    maxBaths: Number,
    minSqft: Number,
    maxSqft: Number,
    minYearBuilt: Number,
    maxYearBuilt: Number,
  },
  { _id: false },
)

const MarketReportSchema = new Schema<IMarketReport>(
  {
    token: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomBytes(24).toString('hex'),
    },
    kind: {
      type: String,
      enum: ['report', 'comparison'],
      required: true,
      default: 'report',
    },
    filters: { type: FiltersSchema },
    filtersA: { type: FiltersSchema },
    filtersB: { type: FiltersSchema },
    result: { type: Schema.Types.Mixed, required: true },
    createdBy: String,
    expiresAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    collection: 'market_reports',
    ...defaultSchemaOptions,
  },
)

MarketReportSchema.index({ token: 1 }, { unique: true })
MarketReportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const MarketReportModel: Model<IMarketReport> =
  mongoose.models['MarketReport'] ||
  mongoose.model<IMarketReport>('MarketReport', MarketReportSchema)

export const MARKET_REPORT_TTL_DAYS = 180
