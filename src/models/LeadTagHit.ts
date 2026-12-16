import mongoose, { Schema, Document, Model } from 'mongoose'

/** One form sent on a page that a Lead Tags rule matched. Kept 90 days, for the admin counts. */
export interface ILeadTagHit extends Document {
  ruleId: mongoose.Types.ObjectId
  at: Date
}

const LeadTagHitSchema = new Schema<ILeadTagHit>({
  ruleId: { type: Schema.Types.ObjectId, required: true },
  at: { type: Date, required: true, default: () => new Date() },
})

LeadTagHitSchema.index({ ruleId: 1, at: -1 })
LeadTagHitSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })

export const LeadTagHitModel: Model<ILeadTagHit> =
  mongoose.models['LeadTagHit'] || mongoose.model<ILeadTagHit>('LeadTagHit', LeadTagHitSchema)
