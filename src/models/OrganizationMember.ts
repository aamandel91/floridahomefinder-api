import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IOrganizationMember extends Document {
  orgId: mongoose.Types.ObjectId
  email: string
  role: string
  invitedBy?: string
  invitedAt?: Date
  joinedAt?: Date
  createdAt: Date
}

const OrganizationMemberSchema = new Schema<IOrganizationMember>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true },
    role: { type: String, required: true },
    invitedBy: { type: String },
    invitedAt: { type: Date },
    joinedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

OrganizationMemberSchema.index({ orgId: 1, email: 1 }, { unique: true })
OrganizationMemberSchema.index({ orgId: 1 })
OrganizationMemberSchema.index({ email: 1 })

export const OrganizationMemberModel: Model<IOrganizationMember> =
  mongoose.models['OrganizationMember'] ||
  mongoose.model<IOrganizationMember>('OrganizationMember', OrganizationMemberSchema)
