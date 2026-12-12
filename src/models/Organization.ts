import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type OrganizationPlan = 'trial' | 'starter' | 'professional' | 'enterprise'
export type OrganizationStatus = 'active' | 'suspended' | 'cancelled'

export interface IOrganization extends Document {
  name: string
  slug: string
  plan: OrganizationPlan
  status: OrganizationStatus
  settings: Record<string, unknown>
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  trialEndsAt?: Date
  primaryDomain?: string
  customDomain?: string
  logoCloudinaryId?: string
  primaryColor: string
  secondaryColor: string
  contactEmail?: string
  contactPhone?: string
  createdAt: Date
  updatedAt: Date
}

const OrganizationSchema = new Schema<IOrganization>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    plan: {
      type: String,
      enum: ['trial', 'starter', 'professional', 'enterprise'],
      default: 'trial',
    },
    status: {
      type: String,
      enum: ['active', 'suspended', 'cancelled'],
      default: 'active',
    },
    settings: { type: Schema.Types.Mixed, default: {} },
    stripeCustomerId: { type: String },
    stripeSubscriptionId: { type: String },
    trialEndsAt: { type: Date },
    primaryDomain: { type: String },
    customDomain: { type: String },
    logoCloudinaryId: { type: String },
    primaryColor: { type: String, default: '#1976d2' },
    secondaryColor: { type: String, default: '#dc004e' },
    contactEmail: { type: String, lowercase: true },
    contactPhone: { type: String },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

export const OrganizationModel: Model<IOrganization> =
  mongoose.models['Organization'] ||
  mongoose.model<IOrganization>('Organization', OrganizationSchema)
