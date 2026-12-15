import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type TeamTenantScope = 'countryclub' | 'floridahomefinder' | 'both'

export interface ITeamMember extends Document {
  tenantScope: TeamTenantScope
  slug: string
  fullName: string
  title: string
  licenseNumber: string
  headshotUrl: string | null
  bio: string | null
  phoneE164: string | null
  email: string | null
  /** SureSend user this profile is synced from (null = added by hand). */
  suresendUserId: string | null
  languages: string[]
  serviceAreaCitySlugs: string[]
  clubSlugs: string[]
  socialLinks: Record<string, string>
  repliersAgentIds: string[]
  sortOrder: number
  active: boolean
  createdAt: Date
  updatedAt: Date
}

const TeamMemberSchema = new Schema<ITeamMember>(
  {
    tenantScope: {
      type: String,
      enum: ['countryclub', 'floridahomefinder', 'both'],
      required: true,
      default: 'both',
    },
    slug: { type: String, required: true, lowercase: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    title: { type: String, default: '' },
    licenseNumber: { type: String, default: '' },
    headshotUrl: { type: String, default: null },
    bio: { type: String, default: null },
    phoneE164: { type: String, default: null },
    email: { type: String, default: null, lowercase: true },
    suresendUserId: { type: String, default: null, index: true },
    languages: { type: [String], default: [] },
    serviceAreaCitySlugs: { type: [String], default: [] },
    clubSlugs: { type: [String], default: [] },
    socialLinks: { type: Schema.Types.Mixed, default: {} },
    repliersAgentIds: { type: [String], default: [] },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

TeamMemberSchema.index({ slug: 1 }, { unique: true })
TeamMemberSchema.index({ active: 1, tenantScope: 1, sortOrder: 1 })

export const TeamMemberModel: Model<ITeamMember> =
  mongoose.models['TeamMember'] ||
  mongoose.model<ITeamMember>('TeamMember', TeamMemberSchema)
