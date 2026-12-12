import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IBlogCategory extends Document {
  name: string
  slug: string
  description?: string
  usageCount: number
  createdAt: Date
}

const BlogCategorySchema = new Schema<IBlogCategory>(
  {
    name: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },
    usageCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

BlogCategorySchema.index({ slug: 1 })

export const BlogCategoryModel: Model<IBlogCategory> =
  mongoose.models['BlogCategory'] ||
  mongoose.model<IBlogCategory>('BlogCategory', BlogCategorySchema)
