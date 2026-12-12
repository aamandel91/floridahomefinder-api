import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IAgent extends Document {
  orgId: mongoose.Types.ObjectId
  userId?: string
  email: string
  firstName?: string
  lastName?: string
  fullName?: string
  phone?: string
  licenseNumber?: string
  bio?: string
  profileImageCloudinaryId?: string
  subdomain?: string
  agentId?: string
  yearsExperience?: number
  specialties: string[]
  languages: string[]
  socialLinks: Record<string, unknown>
  active: boolean
  featured: boolean
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

const AgentSchema = new Schema<IAgent>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    userId: { type: String },
    email: { type: String, required: true, lowercase: true },
    firstName: { type: String },
    lastName: { type: String },
    fullName: { type: String },
    phone: { type: String },
    licenseNumber: { type: String },
    bio: { type: String },
    profileImageCloudinaryId: { type: String },
    subdomain: { type: String, lowercase: true },
    agentId: { type: String },
    yearsExperience: { type: Number },
    specialties: { type: [String], default: [] },
    languages: { type: [String], default: [] },
    socialLinks: { type: Schema.Types.Mixed, default: {} },
    active: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

AgentSchema.index({ orgId: 1, email: 1 }, { unique: true })
AgentSchema.index({ orgId: 1, subdomain: 1 }, { unique: true, sparse: true })
AgentSchema.index({ orgId: 1 })
AgentSchema.index({ email: 1 })

export const AgentModel: Model<IAgent> =
  mongoose.models['Agent'] || mongoose.model<IAgent>('Agent', AgentSchema)
