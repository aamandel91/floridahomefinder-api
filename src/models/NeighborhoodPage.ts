import mongoose, { Schema, Model } from 'mongoose'

/**
 * One neighborhood page at /{city}/{slug}, built from MLS neighborhood names.
 *
 * The nightly sync suggests pages (several MLS spellings merged under one
 * name) and refreshes their stats. A person reviews each one in admin:
 * rename, merge, split, drop or approve. Only approved pages are public, and
 * only approved pages with an approved write-up that meet the price and
 * inventory floors are indexed.
 */
export type NeighborhoodPageStatus = 'suggested' | 'approved' | 'excluded'
export type NeighborhoodWriteUpStatus = 'none' | 'draft' | 'approved'

export interface INeighborhoodPage {
  _id: mongoose.Types.ObjectId
  citySlug: string
  cityName: string
  county?: string
  /** Display name, e.g. "Boca Raton Square". */
  name: string
  slug: string
  /** Exact MLS address.neighborhood spellings this page covers. */
  mlsNames: string[]
  /** Spellings found after approval that look like this page; shown for review, not used yet. */
  newMlsNames: string[]
  status: NeighborhoodPageStatus
  activeCount: number
  soldCount12m: number
  medianSoldPrice12m: number | null
  statsUpdatedAt?: Date
  writeUp?: string
  writeUpStatus: NeighborhoodWriteUpStatus
  reviewedBy?: string
  reviewedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const NeighborhoodPageSchema = new Schema<INeighborhoodPage>(
  {
    citySlug: { type: String, required: true },
    cityName: { type: String, required: true },
    county: { type: String },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true },
    mlsNames: { type: [String], default: [] },
    newMlsNames: { type: [String], default: [] },
    status: { type: String, enum: ['suggested', 'approved', 'excluded'], default: 'suggested' },
    activeCount: { type: Number, default: 0 },
    soldCount12m: { type: Number, default: 0 },
    medianSoldPrice12m: { type: Number, default: null },
    statsUpdatedAt: { type: Date },
    writeUp: { type: String },
    writeUpStatus: { type: String, enum: ['none', 'draft', 'approved'], default: 'none' },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
  },
  { collection: 'neighborhood_pages', timestamps: true },
)

NeighborhoodPageSchema.index({ citySlug: 1, slug: 1 }, { unique: true })
NeighborhoodPageSchema.index({ citySlug: 1, mlsNames: 1 })
NeighborhoodPageSchema.index({ status: 1, medianSoldPrice12m: -1 })

export const NeighborhoodPageModel: Model<INeighborhoodPage> =
  mongoose.models['NeighborhoodPage'] ||
  mongoose.model<INeighborhoodPage>('NeighborhoodPage', NeighborhoodPageSchema)
