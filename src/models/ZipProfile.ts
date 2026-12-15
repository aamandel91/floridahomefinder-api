import mongoose, { Schema, Model } from 'mongoose'

/**
 * One South Florida ZIP code's "cost to own" facts, for the ZIP code hub
 * (/south-florida-zip-codes), the "Best ZIP for…" pages and the box on ZIP
 * pages. Homes only (Residential + Residential Income), for sale, boards
 * 175 + 177.
 *
 * Market numbers refresh nightly from Repliers. Flood and CDD shares refresh
 * weekly: a sample of the ZIP's homes for sale is checked against FEMA's high
 * risk flood zones and the CDD boundaries on SFWMD's special district map.
 */
export interface IZipProfile {
  _id: string // the ZIP
  county: string
  /** Configured city whose page links this ZIP (/{citySlug}/{zip}), if any. */
  citySlug?: string
  /** City name most listings in the ZIP use. */
  cityName?: string
  activeCount: number
  medianListPrice: number | null
  medianPricePerSqft: number | null
  medianDaysOnMarket: number | null
  /** Median year built of homes for sale. */
  medianYearBuilt: number | null
  /** Share (0-1) of homes for sale built in 2002 or later (Florida Building Code). */
  builtAfter2002Share: number | null
  /** Median monthly HOA fee among homes with a monthly fee. */
  medianMonthlyHoa: number | null
  /** Homes for sale that list a monthly HOA fee. */
  monthlyHoaCount: number
  /** Single family homes for sale with no HOA. */
  singleFamilyNoHoaCount: number
  marketUpdatedAt?: Date
  /** Homes checked for flood and CDD. */
  hazardSample: number
  /** Share (0-1) of sampled homes in a FEMA high risk flood zone (SFHA). */
  floodShare: number | null
  /** Share (0-1) of sampled homes inside a Community Development District. */
  cddShare: number | null
  /** CDD names found, most homes first. */
  cddNames: string[]
  hazardsUpdatedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const ZipProfileSchema = new Schema<IZipProfile>(
  {
    _id: { type: String, required: true },
    county: { type: String, required: true },
    citySlug: { type: String },
    cityName: { type: String },
    activeCount: { type: Number, default: 0 },
    medianListPrice: { type: Number, default: null },
    medianPricePerSqft: { type: Number, default: null },
    medianDaysOnMarket: { type: Number, default: null },
    medianYearBuilt: { type: Number, default: null },
    builtAfter2002Share: { type: Number, default: null },
    medianMonthlyHoa: { type: Number, default: null },
    monthlyHoaCount: { type: Number, default: 0 },
    singleFamilyNoHoaCount: { type: Number, default: 0 },
    marketUpdatedAt: { type: Date },
    hazardSample: { type: Number, default: 0 },
    floodShare: { type: Number, default: null },
    cddShare: { type: Number, default: null },
    cddNames: { type: [String], default: [] },
    hazardsUpdatedAt: { type: Date },
  },
  { collection: 'zip_profiles', timestamps: true },
)

export const ZipProfileModel: Model<IZipProfile> =
  (mongoose.models['ZipProfile'] as Model<IZipProfile>) ||
  mongoose.model<IZipProfile>('ZipProfile', ZipProfileSchema)
