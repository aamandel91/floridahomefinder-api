import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IAsset extends Document {
  assetId: string
  email: string
  type: string
  data: Record<string, unknown>
  orgId?: mongoose.Types.ObjectId
  createdAt: Date
}

const AssetSchema = new Schema<IAsset>(
  {
    assetId: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    type: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

AssetSchema.index({ assetId: 1, email: 1, type: 1 }, { unique: true })
AssetSchema.index({ email: 1 })
AssetSchema.index({ orgId: 1 })

export const AssetModel: Model<IAsset> =
  mongoose.models['Asset'] || mongoose.model<IAsset>('Asset', AssetSchema)
