import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ILead extends Document {
  orgId: mongoose.Types.ObjectId
  firstName?: string
  lastName?: string
  email: string
  phone?: string
  source?: string
  status: string
  assignedTo?: string
  propertyInterest?: string
  tags: string[]
  customFields: Record<string, unknown>
  notes?: string
  lastContactAt?: Date
  createdAt: Date
  updatedAt: Date
}

const LeadSchema = new Schema<ILead>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    firstName: { type: String },
    lastName: { type: String },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String },
    source: { type: String },
    status: { type: String, default: 'new' },
    assignedTo: { type: String, lowercase: true },
    propertyInterest: { type: String },
    tags: { type: [String], default: [] },
    customFields: { type: Schema.Types.Mixed, default: {} },
    notes: { type: String },
    lastContactAt: { type: Date },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

LeadSchema.index({ orgId: 1, status: 1 })
LeadSchema.index({ assignedTo: 1 })
LeadSchema.index({ createdAt: -1 })

export const LeadModel: Model<ILead> =
  mongoose.models['Lead'] || mongoose.model<ILead>('Lead', LeadSchema)
