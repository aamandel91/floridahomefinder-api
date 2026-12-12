import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IInvitation extends Document {
  orgId: mongoose.Types.ObjectId
  email: string
  role: string
  token: string
  invitedBy?: string
  expiresAt?: Date
  acceptedAt?: Date
  createdAt: Date
}

const InvitationSchema = new Schema<IInvitation>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true },
    role: { type: String, required: true },
    token: { type: String, required: true, unique: true },
    invitedBy: { type: String },
    expiresAt: { type: Date },
    acceptedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

InvitationSchema.index({ orgId: 1 })
InvitationSchema.index({ token: 1 })

export const InvitationModel: Model<IInvitation> =
  mongoose.models['Invitation'] ||
  mongoose.model<IInvitation>('Invitation', InvitationSchema)
