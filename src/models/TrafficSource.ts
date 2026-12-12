import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface ITrafficSource extends Document {
  clientId: number
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmTerm?: string
  utmContent?: string
  referer?: string
  landingPage?: string
  trafficType?: string
  createdAt: Date
}

const TrafficSourceSchema = new Schema<ITrafficSource>(
  {
    clientId: { type: Number, required: true },
    utmSource: { type: String },
    utmMedium: { type: String },
    utmCampaign: { type: String },
    utmTerm: { type: String },
    utmContent: { type: String },
    referer: { type: String },
    landingPage: { type: String },
    trafficType: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

TrafficSourceSchema.index({ clientId: 1 })
TrafficSourceSchema.index({ trafficType: 1 })

export const TrafficSourceModel: Model<ITrafficSource> =
  mongoose.models['TrafficSource'] ||
  mongoose.model<ITrafficSource>('TrafficSource', TrafficSourceSchema)
