import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type ClubRevisionSource = 'mcp' | 'admin'

export interface IClubRevision extends Document {
  clubId: mongoose.Types.ObjectId
  slug: string
  actor: string
  source: ClubRevisionSource
  snapshot: Record<string, unknown>
  createdAt: Date
}

const ClubRevisionSchema = new Schema(
  {
    clubId: { type: Schema.Types.ObjectId, required: true, index: true },
    slug: { type: String, required: true },
    actor: { type: String, required: true },
    source: { type: String, enum: ['mcp', 'admin'], required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
  },
  {
    ...defaultSchemaOptions,
    timestamps: { createdAt: true, updatedAt: false },
  },
)

ClubRevisionSchema.index({ clubId: 1, createdAt: -1 })

export const ClubRevisionModel: Model<IClubRevision> =
  mongoose.models.ClubRevision ||
  mongoose.model<IClubRevision>('ClubRevision', ClubRevisionSchema)
