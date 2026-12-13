import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/** One admin upload in the image library (stored on Cloudinary). */
export interface IMediaAsset extends Document {
  url: string
  publicId: string
  resourceType: string
  name: string
  folder: string
  mime: string
  bytes: number
  width?: number
  height?: number
  uploadedBy?: string
  createdAt: Date
  updatedAt: Date
}

const MediaAssetSchema = new Schema<IMediaAsset>(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    resourceType: { type: String, default: 'image' },
    name: { type: String, required: true },
    folder: { type: String, default: 'library' },
    mime: { type: String },
    bytes: { type: Number },
    width: { type: Number },
    height: { type: Number },
    uploadedBy: { type: String },
  },
  { timestamps: true, ...defaultSchemaOptions },
)

MediaAssetSchema.index({ createdAt: -1 })
MediaAssetSchema.index({ folder: 1, createdAt: -1 })

export const MediaAssetModel: Model<IMediaAsset> =
  mongoose.models['MediaAsset'] ||
  mongoose.model<IMediaAsset>('MediaAsset', MediaAssetSchema, 'media_assets')
