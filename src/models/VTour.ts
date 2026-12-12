import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IVTour extends Document {
  vtourId: string
  ownerId?: string
  data: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const VTourSchema = new Schema<IVTour>(
  {
    vtourId: { type: String, required: true, unique: true },
    ownerId: { type: String },
    data: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

export const VTourModel: Model<IVTour> =
  mongoose.models['VTour'] || mongoose.model<IVTour>('VTour', VTourSchema)
