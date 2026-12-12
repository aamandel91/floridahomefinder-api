import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IWebhook extends Document {
  type: string
  payload: Record<string, unknown>
  status: string
  createdAt: Date
}

const WebhookSchema = new Schema<IWebhook>(
  {
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  {
    timestamps: false,
    ...defaultSchemaOptions,
  },
)

export const WebhookModel: Model<IWebhook> =
  mongoose.models['Webhook'] || mongoose.model<IWebhook>('Webhook', WebhookSchema)
