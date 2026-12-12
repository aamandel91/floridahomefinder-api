import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export interface IAdminUser extends Document {
  email: string
  passwordHash: string
  firstName?: string
  lastName?: string
  role: string
  createdAt: Date
  updatedAt: Date
}

const AdminUserSchema = new Schema<IAdminUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    firstName: { type: String },
    lastName: { type: String },
    role: { type: String, default: 'admin' },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

export const AdminUserModel: Model<IAdminUser> =
  mongoose.models['AdminUser'] ||
  mongoose.model<IAdminUser>('AdminUser', AdminUserSchema)
