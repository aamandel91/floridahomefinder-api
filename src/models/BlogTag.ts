import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IBlogTag extends Document {
  name: string
  slug: string
  usageCount: number
  createdAt: Date
}

const BlogTagSchema = new Schema<IBlogTag>(
  {
    name: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    usageCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

BlogTagSchema.index({ slug: 1 })

export const BlogTagModel: Model<IBlogTag> =
  mongoose.models['BlogTag'] || mongoose.model<IBlogTag>('BlogTag', BlogTagSchema)
