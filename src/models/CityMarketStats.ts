import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IMarketTimelineEntry {
  date: string        // "YYYY-MM"
  avgSoldPrice: number
  medSoldPrice: number
  count: number
}

export interface ICityMarketStats extends Document {
  city: string
  citySlug: string
  county: string
  /** Average active list price (current snapshot) */
  avgListPrice: number
  /** Median active list price (current snapshot) */
  medListPrice: number
  /** Total active listing count (current snapshot) */
  activeListingCount: number
  /** Monthly sold-price timeline (up to 24 months, unfiltered) */
  timeline: IMarketTimelineEntry[]
  /** Price trend direction computed from oldest vs newest 3-month slice */
  trendDirection: 'up' | 'down' | 'flat'
  /** Absolute trend percentage (e.g. 4.2 means ±4.2%) */
  trendPercentage: number
  /** Average days on market across timeline window */
  avgDaysOnMarket: number
  /** Timestamp of last successful sync */
  syncedAt: Date
  createdAt: Date
  updatedAt: Date
}

const TimelineEntrySchema = new Schema<IMarketTimelineEntry>(
  {
    date:         { type: String, required: true },
    avgSoldPrice: { type: Number, default: 0 },
    medSoldPrice: { type: Number, default: 0 },
    count:        { type: Number, default: 0 },
  },
  { _id: false },
)

const CityMarketStatsSchema = new Schema<ICityMarketStats>(
  {
    city:               { type: String, required: true },
    citySlug:           { type: String, required: true, unique: true, lowercase: true },
    county:             { type: String, required: true },
    avgListPrice:       { type: Number, default: 0 },
    medListPrice:       { type: Number, default: 0 },
    activeListingCount: { type: Number, default: 0 },
    timeline:           { type: [TimelineEntrySchema], default: [] },
    trendDirection:     { type: String, enum: ['up', 'down', 'flat'], default: 'flat' },
    trendPercentage:    { type: Number, default: 0 },
    avgDaysOnMarket:    { type: Number, default: 0 },
    syncedAt:           { type: Date },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

CityMarketStatsSchema.index({ citySlug: 1 })
CityMarketStatsSchema.index({ county: 1 })

export const CityMarketStatsModel: Model<ICityMarketStats> =
  mongoose.models['CityMarketStats'] ||
  mongoose.model<ICityMarketStats>('CityMarketStats', CityMarketStatsSchema)
