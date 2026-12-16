import mongoose, { Schema, Model } from 'mongoose'

/**
 * One row per sold home's /homes/ URL, for the sold-homes sitemap.
 * Filled from Repliers one month at a time (services/soldListingIndex.ts),
 * so the sitemap no longer walks every sale from Repliers each day.
 *
 * Kept small on purpose (about 1 million rows at 10 years): the path is the
 * _id, and only the fields the sitemap needs are stored.
 */
export interface ISoldListingIndex {
  /** Canonical /homes/ path. One row per address: the latest sale wins. */
  _id: string
  mlsNumber: string
  /** YYYY-MM-DD; the sitemap <lastmod>. */
  soldDate: string
  address: {
    streetNumber?: string
    streetDirectionPrefix?: string
    streetDirection?: string
    streetName?: string
    streetSuffix?: string
    unitNumber?: string
    city?: string
    state?: string
    zip?: string
  }
  image?: string
  /** MLS neighborhood name as listed; feeds neighborhood sold stats. */
  neighborhood?: string
  soldPrice?: number
}

const SoldListingIndexSchema = new Schema<ISoldListingIndex>(
  {
    _id: { type: String, required: true },
    mlsNumber: { type: String, required: true },
    soldDate: { type: String, required: true },
    address: { type: Schema.Types.Mixed, required: true },
    image: { type: String },
    neighborhood: { type: String },
    soldPrice: { type: Number },
  },
  { collection: 'sold_listing_index', versionKey: false },
)

// Neighborhood sold stats: sales per city + neighborhood in a date window.
SoldListingIndexSchema.index({ 'address.city': 1, neighborhood: 1, soldDate: -1 })

export const SoldListingIndexModel: Model<ISoldListingIndex> =
  mongoose.models['SoldListingIndex'] ||
  mongoose.model<ISoldListingIndex>('SoldListingIndex', SoldListingIndexSchema)

/** Progress of the sold index: how far back it is filled, and the last daily pass. */
export interface ISoldListingIndexState {
  _id: string
  /** Oldest month start (YYYY-MM-DD) already filled. Unset until the first month is done. */
  backfilledFrom?: string
  /** Last time recent sales were refreshed. */
  recentSyncedAt?: Date
  /** Commercial purge: last _id checked; purge is done once commercialPurgedAt is set. */
  commercialPurgeAfter?: string
  commercialPurgedAt?: Date
}

const SoldListingIndexStateSchema = new Schema<ISoldListingIndexState>(
  {
    _id: { type: String, required: true },
    backfilledFrom: { type: String },
    recentSyncedAt: { type: Date },
    commercialPurgeAfter: { type: String },
    commercialPurgedAt: { type: Date },
  },
  { collection: 'sold_listing_index_state', versionKey: false },
)

export const SoldListingIndexStateModel: Model<ISoldListingIndexState> =
  mongoose.models['SoldListingIndexState'] ||
  mongoose.model<ISoldListingIndexState>('SoldListingIndexState', SoldListingIndexStateSchema)
