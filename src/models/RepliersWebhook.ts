import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IRepliersWebhookSubscription extends Document {
  webhookId: number
  event: string
  targetUrl: string
  hookSecret: string
  configuration?: Record<string, unknown>
  active: boolean
  createdAt: Date
  updatedAt: Date
}

const RepliersWebhookSubscriptionSchema = new Schema<IRepliersWebhookSubscription>(
  {
    webhookId: { type: Number, required: true },
    event: { type: String, required: true },
    targetUrl: { type: String, required: true },
    hookSecret: { type: String, default: '' },
    configuration: { type: Schema.Types.Mixed },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, ...defaultSchemaOptions },
)

export const RepliersWebhookSubscriptionModel: Model<IRepliersWebhookSubscription> =
  mongoose.models['RepliersWebhookSubscription'] ||
  mongoose.model<IRepliersWebhookSubscription>(
    'RepliersWebhookSubscription',
    RepliersWebhookSubscriptionSchema,
  )

export interface IRepliersWebhookEvent extends Document {
  webhookSubscriptionId: mongoose.Types.ObjectId
  event: string
  payload: Record<string, unknown>
  status: 'received' | 'processing' | 'processed' | 'failed' | 'skipped'
  processedAt?: Date
  error?: string
  createdAt: Date
}

const RepliersWebhookEventSchema = new Schema<IRepliersWebhookEvent>(
  {
    webhookSubscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'RepliersWebhookSubscription',
      required: true,
    },
    event: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, default: 'received' },
    processedAt: { type: Date },
    error: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: false, ...defaultSchemaOptions },
)

RepliersWebhookEventSchema.index({ status: 1, createdAt: 1 })

export const RepliersWebhookEventModel: Model<IRepliersWebhookEvent> =
  mongoose.models['RepliersWebhookEvent'] ||
  mongoose.model<IRepliersWebhookEvent>(
    'RepliersWebhookEvent',
    RepliersWebhookEventSchema,
  )
