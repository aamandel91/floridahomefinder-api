import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type BlogStatus = 'draft' | 'published'

export interface IBlogSuggestedTags {
  cities?: string[]
  neighborhoods?: string[]
  counties?: string[]
  topics?: string[]
  audience?: string[]
  seasonality?: string[]
  reasoning?: string
  model?: string
  ran_at?: string
  input_tokens?: number
  output_tokens?: number
  truncated?: boolean
  input_size_bytes?: number
  ok?: boolean
  error?: string
}

export interface IBlog extends Document {
  slug: string
  title: string
  description: string
  content: string
  featuredImageUrl?: string
  featuredImageCloudinaryId?: string
  authorEmail: string
  authorName?: string
  status: BlogStatus
  tags: string[]
  categories: string[]
  metaTitle?: string
  metaDescription?: string
  metaKeywords: string[]
  aiSuggestedMeta: boolean
  aiSuggestedTags: boolean
  suggestedTags?: IBlogSuggestedTags
  rejectedTags: string[]
  autoTaggedAt?: Date
  publishedAt?: Date
  /** Question/answer pairs shown to Google as FAQPage schema (moved out of old Sierra post bodies). */
  faq: { question: string; answer: string }[]
  orgId?: mongoose.Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const BlogSchema = new Schema<IBlog>(
  {
    slug: { type: String, required: true, unique: true, lowercase: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    content: { type: String, required: true },
    featuredImageUrl: { type: String },
    featuredImageCloudinaryId: { type: String },
    authorEmail: { type: String, required: true, lowercase: true },
    authorName: { type: String },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    tags: { type: [String], default: [] },
    categories: { type: [String], default: [] },
    metaTitle: { type: String },
    metaDescription: { type: String },
    metaKeywords: { type: [String], default: [] },
    aiSuggestedMeta: { type: Boolean, default: false },
    aiSuggestedTags: { type: Boolean, default: false },
    suggestedTags: { type: Schema.Types.Mixed },
    rejectedTags: { type: [String], default: [] },
    autoTaggedAt: { type: Date },
    publishedAt: { type: Date },
    faq: {
      type: [{ _id: false, question: { type: String, required: true }, answer: { type: String, required: true } }],
      default: [],
    },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

BlogSchema.index({ status: 1, publishedAt: -1 })
BlogSchema.index({ authorEmail: 1 })
BlogSchema.index({ orgId: 1 })

export const BlogModel: Model<IBlog> =
  mongoose.models['Blog'] || mongoose.model<IBlog>('Blog', BlogSchema)
