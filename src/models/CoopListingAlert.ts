import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * A listing agent told another agent "our listing fits your client" from the
 * SureSend reverse prospecting tool. Unique on buyer + listing + price, so
 * the same nudge is sent once unless the price changes.
 */
export interface ICoopListingAlert extends Document {
  email: string
  mlsNumber: string
  listPrice: number
  ownerUserId?: string
  listingAgentUserId?: string
  personId?: string
  createdAt: Date
  updatedAt: Date
}

const CoopListingAlertSchema = new Schema<ICoopListingAlert>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    mlsNumber: { type: String, required: true },
    listPrice: { type: Number, required: true },
    ownerUserId: { type: String },
    listingAgentUserId: { type: String },
    personId: { type: String },
  },
  { timestamps: true, collection: 'coop_listing_alerts', ...defaultSchemaOptions },
)

CoopListingAlertSchema.index({ email: 1, mlsNumber: 1, listPrice: 1 }, { unique: true })
CoopListingAlertSchema.index({ mlsNumber: 1 })

export const CoopListingAlertModel: Model<ICoopListingAlert> =
  (mongoose.models['CoopListingAlert'] as Model<ICoopListingAlert>) ||
  mongoose.model<ICoopListingAlert>('CoopListingAlert', CoopListingAlertSchema)
