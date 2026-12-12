import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type AnalyticsEventType =
  | 'pageview'
  | 'search'
  | 'propertyView'
  | 'inquiry'
  | 'assumable_calculator_viewed'
  | 'assumable_calculator_calculated'
  | 'assumable_contact_agent'

export interface IAnalyticsEvent extends Document {
  type: AnalyticsEventType
  path: string
  sessionId?: string
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const AnalyticsEventSchema = new Schema<IAnalyticsEvent>(
  {
    type: {
      type: String,
      enum: [
        'pageview',
        'search',
        'propertyView',
        'inquiry',
        'assumable_calculator_viewed',
        'assumable_calculator_calculated',
        'assumable_contact_agent',
      ],
      required: true,
      index: true,
    },
    path: { type: String, default: '/' },
    sessionId: { type: String, index: true },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: true, ...defaultSchemaOptions },
)

AnalyticsEventSchema.index({ createdAt: -1 })
AnalyticsEventSchema.index({ type: 1, createdAt: -1 })

export const AnalyticsEventModel: Model<IAnalyticsEvent> =
  mongoose.models['AnalyticsEvent'] ||
  mongoose.model<IAnalyticsEvent>('AnalyticsEvent', AnalyticsEventSchema)
