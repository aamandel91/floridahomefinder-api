import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * One document per (anonymous visitor, for-sale listing) pair, refreshed on
 * each view. Feeds "Buyers who viewed this home also viewed" on the listing
 * page. visitorId is a random id the browser makes; no email, IP or user id
 * is stored, so nothing here identifies a person.
 */
export interface IListingCoView extends Document {
  visitorId: string
  mlsNumber: string
  viewedAt: Date
}

const ListingCoViewSchema = new Schema<IListingCoView>(
  {
    visitorId: { type: String, required: true },
    mlsNumber: { type: String, required: true },
    viewedAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'listing_co_views', ...defaultSchemaOptions },
)

ListingCoViewSchema.index({ visitorId: 1, mlsNumber: 1 }, { unique: true })
ListingCoViewSchema.index({ mlsNumber: 1, viewedAt: -1 })
ListingCoViewSchema.index({ viewedAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })

export const ListingCoViewModel: Model<IListingCoView> =
  mongoose.models['ListingCoView'] ||
  mongoose.model<IListingCoView>('ListingCoView', ListingCoViewSchema)
