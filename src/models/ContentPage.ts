import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IContentModule {
  id: string
  type: string
  config: Record<string, unknown>
}

export interface ISidebarSection {
  id: string
  type: string
  config: Record<string, unknown>
}

export interface IContentPageContent {
  modules: IContentModule[]
  sidebar: ISidebarSection[]
}

export interface IContentPage extends Document {
  orgId: mongoose.Types.ObjectId
  title: string
  slug: string
  content: IContentPageContent
  status: string
  featuredImageUrl?: string
  featuredImageCloudinaryId?: string
  isTemplate: boolean
  templateName?: string
  parentPageId?: mongoose.Types.ObjectId
  category?: string
  metaTitle?: string
  metaDescription?: string
  metaKeywords: string[]
  robots: string
  customCss?: string
  customJs?: string
  publishedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const ContentPageSchema = new Schema<IContentPage>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    title: { type: String, required: true },
    slug: { type: String, required: true, lowercase: true },
    content: {
      type: Schema.Types.Mixed,
      default: { modules: [], sidebar: [] },
    },
    status: { type: String, default: 'draft' },
    featuredImageUrl: { type: String },
    featuredImageCloudinaryId: { type: String },
    isTemplate: { type: Boolean, default: false },
    templateName: { type: String },
    parentPageId: { type: Schema.Types.ObjectId, ref: 'ContentPage' },
    category: { type: String },
    metaTitle: { type: String },
    metaDescription: { type: String },
    metaKeywords: { type: [String], default: [] },
    robots: { type: String, default: 'index,follow' },
    customCss: { type: String },
    customJs: { type: String },
    publishedAt: { type: Date },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

ContentPageSchema.index({ orgId: 1, slug: 1 }, { unique: true })
ContentPageSchema.index({ orgId: 1, status: 1 })

export const ContentPageModel: Model<IContentPage> =
  mongoose.models['ContentPage'] ||
  mongoose.model<IContentPage>('ContentPage', ContentPageSchema)
