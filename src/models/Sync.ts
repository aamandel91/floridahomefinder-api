import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ISync extends Document {
  lastProcessedAt?: Date
  createdAt: Date
}

const SyncSchema = new Schema<ISync>(
  {
    lastProcessedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

export const SyncModel: Model<ISync> =
  mongoose.models['Sync'] || mongoose.model<ISync>('Sync', SyncSchema)
