import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ISocial extends Document {
  email: string
  type: string
  tokens: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const SocialSchema = new Schema<ISocial>(
  {
    email: { type: String, required: true, lowercase: true },
    type: { type: String, required: true },
    tokens: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

SocialSchema.index({ email: 1, type: 1 }, { unique: true })

export const SocialModel: Model<ISocial> =
  mongoose.models['Social'] || mongoose.model<ISocial>('Social', SocialSchema)
