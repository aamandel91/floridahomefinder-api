import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'
import type { SitePageWidget } from '../config/sitePages/index.js'

/**
 * Admin-saved content page (Admin > Content Pages), e.g. /mortgage/fha-loans-florida.
 *
 * A document whose path matches a built-in page (config/sitePages) replaces
 * it; any other path adds a page. Deleting the document puts the built-in
 * page back (or removes an added one). See lib/sitePages.ts.
 */
export interface ISitePage extends Document {
  path: string
  title: string
  metaTitle: string
  metaDescription: string
  summary: string
  widget: SitePageWidget
  order: number
  markdown: string
  published: boolean
  updatedAt: Date
}

const SitePageSchema = new Schema<ISitePage>(
  {
    path: { type: String, required: true, unique: true, maxlength: 120 },
    title: { type: String, required: true, maxlength: 140 },
    metaTitle: { type: String, default: '', maxlength: 140 },
    metaDescription: { type: String, default: '', maxlength: 320 },
    summary: { type: String, default: '', maxlength: 300 },
    widget: { type: String, default: 'none' },
    order: { type: Number, default: 100 },
    markdown: { type: String, default: '' },
    published: { type: Boolean, default: true },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: false, minimize: false, ...defaultSchemaOptions },
)

export const SitePageModel: Model<ISitePage> =
  mongoose.models['SitePage'] || mongoose.model<ISitePage>('SitePage', SitePageSchema)
