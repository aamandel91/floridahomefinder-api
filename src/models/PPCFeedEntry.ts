import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IPPCFeedEntry extends Document {
  key: string
  label: string
  url: string
  path: string
  city?: string
  neighborhood?: string
  subType?: string
  filters: Record<string, unknown>
  feedName: string
  listingCount?: number
  createdAt: Date
  updatedAt: Date
}

const PPCFeedEntrySchema = new Schema<IPPCFeedEntry>(
  {
    key:          { type: String, required: true, unique: true, index: true },
    label:        { type: String },
    url:          { type: String, required: true },
    path:         { type: String },
    city:         { type: String },
    neighborhood: { type: String },
    subType:      { type: String },
    filters:      { type: Schema.Types.Mixed, default: {} },
    feedName:     { type: String, default: 'default' },
    listingCount: { type: Number },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

PPCFeedEntrySchema.index({ feedName: 1 })

export const PPCFeedEntryModel: Model<IPPCFeedEntry> =
  mongoose.models['PPCFeedEntry'] ||
  mongoose.model<IPPCFeedEntry>('PPCFeedEntry', PPCFeedEntrySchema)
