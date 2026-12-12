import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ILeadActivity extends Document {
  orgId: mongoose.Types.ObjectId
  leadId: mongoose.Types.ObjectId
  activityType: string
  description?: string
  performedBy?: string
  metadata: Record<string, unknown>
  createdAt: Date
}

const LeadActivitySchema = new Schema<ILeadActivity>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    activityType: { type: String, required: true },
    description: { type: String },
    performedBy: { type: String },
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

LeadActivitySchema.index({ leadId: 1, createdAt: -1 })
LeadActivitySchema.index({ orgId: 1 })

export const LeadActivityModel: Model<ILeadActivity> =
  mongoose.models['LeadActivity'] ||
  mongoose.model<ILeadActivity>('LeadActivity', LeadActivitySchema)
