import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IAcl extends Document {
  email: string
  role: number
  orgId?: mongoose.Types.ObjectId
  createdAt: Date
}

const AclSchema = new Schema<IAcl>(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    role: { type: Number, required: true },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

AclSchema.index({ orgId: 1 })

export const AclModel: Model<IAcl> =
  mongoose.models['Acl'] || mongoose.model<IAcl>('Acl', AclSchema)
