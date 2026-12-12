import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IAdminSetting extends Document {
  key: string
  value: Record<string, unknown>
  description?: string
  updatedBy?: string
  orgId?: mongoose.Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const AdminSettingSchema = new Schema<IAdminSetting>(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    description: { type: String },
    updatedBy: { type: String },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

AdminSettingSchema.index({ orgId: 1 })

export const AdminSettingModel: Model<IAdminSetting> =
  mongoose.models['AdminSetting'] ||
  mongoose.model<IAdminSetting>('AdminSetting', AdminSettingSchema)
