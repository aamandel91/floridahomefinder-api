import type { CityTypePageSettings } from '../lib/cityTypePages.js'
import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ICityNeighborhoodStats {
  activeCount: number
  minPrice?: number
  maxPrice?: number
  medianPrice?: number
  avgPricePerSqft?: number
  minSqft?: number
  maxSqft?: number
  minBeds?: number
  maxBeds?: number
  avgHoa?: number
  statsUpdatedAt?: Date
}

export interface IRoomPremium {
  /** Whole percent: size-matched median sold $/sq ft, Excellent vs Average or lower. */
  pctMore: number
  updatedCount: number
  otherCount: number
}

export interface ICityNeighborhood {
  name: string
  activeCount: number
  /** SEO priority tier copied from the matching Club document during neighborhood-stats-sync. */
  clubTier?: 1 | 2 | null
  stats?: ICityNeighborhoodStats
}

export interface ICityLifestyle {
  guide: Array<{ heading: string; blurb: string; neighborhoods: string[] }>
  thingsToDo: Array<{ name: string; blurb: string }>
}

/**
 * Cron-synced MLS city page data (collection `cities`).
 *
 * This is NOT the admin-managed city. Admin-authored city content (hero,
 * guide, boundary, clubs) lives on the `Area`/`City` model in Area.ts
 * (collection `areas`). Both are joined by `slug` when the public /{city}
 * page renders.
 */
export interface ICity extends Document {
  name: string
  slug: string
  county: string
  state: string
  lat?: number
  lng?: number
  listingCount: number
  listingCountUpdatedAt?: Date
  /** Zip codes with active listings in this city, pre-calculated by cron. */
  zipCodes: string[]
  /** Active listing count per zip in this city, from the same sync. */
  zipCounts: Record<string, number>
  /** Neighborhoods with active listing counts, pre-calculated by cron. */
  neighborhoods: ICityNeighborhood[]
  /**
   * Per-subtype active listing counts, keyed by subtype slug.
   * e.g. { 'condos': 412, 'single-family-homes': 87, ... }
   * Only subtypes with count > 0 are guaranteed to be present.
   */
  subTypeCounts: Record<string, number>
  /**
   * Per-subtype median active list prices, keyed by subtype slug.
   * Populated by city-page-data-sync alongside subTypeCounts.
   */
  subTypeMedianPrices: Record<string, number>
  /**
   * Single-family sales in the last 12 months: how much more per sq ft homes
   * sold when the kitchen / bathroom was rated Excellent from photos vs
   * Average or lower, within size bands. A room is missing when either group
   * has too few rated sales (see services/roomPremiums.ts).
   */
  roomPremiums?: { kitchen?: IRoomPremium; bathroom?: IRoomPremium } | null
  /** Share (0-1) of active sale listings with Repliers photo scores. */
  photoScoreCoverage?: number | null
  /** Timestamp of last full page-data sync (zips + neighborhoods + subtype counts). */
  pageDataUpdatedAt?: Date
  featured: boolean
  orderIndex: number
  status: 'draft' | 'published'
  metaTitle?: string
  metaDescription?: string
  /** Admin: photo shown under the city page heading. */
  heroImageUrl?: string
  /** Admin: plain-text paragraphs added under the automatic intro sentence. */
  intro?: string
  /** Admin: neighborhood guide + things to do. Null = the built-in copy in the website code. */
  lifestyle?: ICityLifestyle | null
  /** Admin: kept off the sitemap and city lists, and the page is noindex. */
  hidden: boolean
  /** Admin: a city added from the MLS list, synced nightly along with the built-in cities. */
  addedByAdmin: boolean
  /** Admin > City Type Pages: per-type on/off, intro and Google text, keyed by niche slug (lib/cityTypePages.ts). */
  typePages?: Record<string, CityTypePageSettings> | null
  /** Admin > ZIP & School Pages: per-ZIP settings, keyed by ZIP (same shape as typePages). */
  zipPages?: Record<string, CityTypePageSettings> | null
  /** Admin > ZIP & School Pages: per school zone / district page, keyed by its URL slug. */
  schoolPages?: Record<string, CityTypePageSettings> | null
  createdAt: Date
  updatedAt: Date
}

const NeighborhoodStatsSchema = new Schema<ICityNeighborhoodStats>(
  {
    activeCount:    { type: Number, default: 0 },
    minPrice:       { type: Number },
    maxPrice:       { type: Number },
    medianPrice:    { type: Number },
    avgPricePerSqft:{ type: Number },
    minSqft:        { type: Number },
    maxSqft:        { type: Number },
    minBeds:        { type: Number },
    maxBeds:        { type: Number },
    avgHoa:         { type: Number },
    statsUpdatedAt: { type: Date },
  },
  { _id: false },
)

const NeighborhoodSchema = new Schema<ICityNeighborhood>(
  {
    name:        { type: String, required: true },
    activeCount: { type: Number, default: 0 },
    clubTier:    { type: Number, enum: [1, 2, null], default: null },
    stats:       { type: NeighborhoodStatsSchema },
  },
  { _id: false },
)

const CitySchema = new Schema<ICity>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    county: { type: String, required: true },
    state: { type: String, required: true, default: 'Florida' },
    lat: { type: Number },
    lng: { type: Number },
    listingCount: { type: Number, default: 0 },
    listingCountUpdatedAt: { type: Date },
    zipCodes: { type: [String], default: [] },
    zipCounts: { type: Schema.Types.Mixed, default: {} },
    neighborhoods: { type: [NeighborhoodSchema], default: [] },
    subTypeCounts:        { type: Schema.Types.Mixed, default: {} },
    subTypeMedianPrices:  { type: Schema.Types.Mixed, default: {} },
    roomPremiums:         { type: Schema.Types.Mixed, default: null },
    photoScoreCoverage:   { type: Number, default: null },
    pageDataUpdatedAt: { type: Date },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    status: { type: String, enum: ['draft', 'published'], default: 'published' },
    metaTitle: { type: String },
    metaDescription: { type: String },
    heroImageUrl: { type: String },
    intro: { type: String },
    lifestyle: { type: Schema.Types.Mixed, default: null },
    hidden: { type: Boolean, default: false },
    addedByAdmin: { type: Boolean, default: false },
    typePages: { type: Schema.Types.Mixed, default: undefined },
    zipPages: { type: Schema.Types.Mixed, default: undefined },
    schoolPages: { type: Schema.Types.Mixed, default: undefined },
  },
  {
    timestamps: true,
    collection: 'cities',
    ...defaultSchemaOptions,
  },
)

CitySchema.index({ slug: 1 })
CitySchema.index({ status: 1, county: 1, orderIndex: 1 })
CitySchema.index({ featured: 1 })
CitySchema.index({ county: 1 })

/**
 * The MLS city page-data model. Registered as `MlsCity` so it cannot be
 * confused with the admin-managed `City` (Area.ts).
 */
export const MlsCityModel: Model<ICity> =
  (mongoose.models['MlsCity'] as Model<ICity>) ||
  mongoose.model<ICity>('MlsCity', CitySchema)

export { CitySchema as MlsCitySchema }
