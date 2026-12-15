import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Saved copy of the South Florida LiveBy school sweep used by the
 * school-rating search filter. Kept in Mongo so a backend restart reads it
 * back instead of re-sending the whole grid of Repliers /locations calls.
 */
export interface IRegionalSchoolCache extends Document {
  key: string
  schools: Array<{
    name: string
    level: 'elementary' | 'middle' | 'high'
    rating: number
    lat: number
    lng: number
  }>
  fetchedAt: Date
}

const RegionalSchoolCacheSchema = new Schema<IRegionalSchoolCache>(
  {
    key: { type: String, required: true, unique: true },
    schools: {
      type: [
        {
          _id: false,
          name: { type: String, required: true },
          level: { type: String, enum: ['elementary', 'middle', 'high'], required: true },
          rating: { type: Number, required: true },
          lat: { type: Number, required: true },
          lng: { type: Number, required: true },
        },
      ],
      default: [],
    },
    fetchedAt: { type: Date, required: true },
  },
  { collection: 'regional_school_cache', ...defaultSchemaOptions },
)

export const RegionalSchoolCacheModel: Model<IRegionalSchoolCache> =
  mongoose.models['RegionalSchoolCache'] ||
  mongoose.model<IRegionalSchoolCache>('RegionalSchoolCache', RegionalSchoolCacheSchema)
