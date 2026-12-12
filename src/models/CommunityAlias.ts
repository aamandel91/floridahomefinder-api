import mongoose, { Schema, Document, Model, Types } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

export type MergeType =
  | 'strip-phase'
  | 'strip-section'
  | 'strip-unit'
  | 'expand-abbreviation'
  | 'strip-then-expand'
  | 'manual'

export type AliasStatus = 'pending' | 'approved' | 'rejected'

export interface ICommunityAlias extends Document {
  cityId: Types.ObjectId
  citySlug: string
  cityName: string

  /** Raw MLS name as it appears in Repliers/City.neighborhoods, e.g. "Country Isles Sec 2" */
  variantName: string
  /** URL slug, e.g. "country-isles-sec-2" */
  variantSlug: string
  /** Active listing count for the variant name alone */
  variantListingCount: number

  /** Resolved canonical display name, e.g. "Country Isles" */
  canonicalName: string
  /** Canonical URL slug, e.g. "country-isles" */
  canonicalSlug: string
  /** Active listing count for the canonical name alone */
  canonicalListingCount: number

  mergeType: MergeType
  status: AliasStatus

  /** ISO timestamp of last auto-detection run */
  autoDetectedAt: Date
  approvedAt?: Date
  rejectedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const CommunityAliasSchema = new Schema<ICommunityAlias>(
  {
    cityId:   { type: Schema.Types.ObjectId, ref: 'City', required: true },
    citySlug: { type: String, required: true },
    cityName: { type: String, required: true },

    variantName:         { type: String, required: true },
    variantSlug:         { type: String, required: true },
    variantListingCount: { type: Number, default: 0 },

    canonicalName:         { type: String, required: true },
    canonicalSlug:         { type: String, required: true },
    canonicalListingCount: { type: Number, default: 0 },

    mergeType: {
      type: String,
      enum: ['strip-phase', 'strip-section', 'strip-unit', 'expand-abbreviation', 'strip-then-expand', 'manual'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },

    autoDetectedAt: { type: Date },
    approvedAt:     { type: Date },
    rejectedAt:     { type: Date },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

/** One canonical per variant per city */
CommunityAliasSchema.index({ citySlug: 1, variantSlug: 1 }, { unique: true })
/** Admin list sorted by listing count */
CommunityAliasSchema.index({ status: 1, variantListingCount: -1 })
/** Fast canonical-map lookups: fetch all approved aliases */
CommunityAliasSchema.index({ status: 1 })

export const CommunityAliasModel: Model<ICommunityAlias> =
  mongoose.models['CommunityAlias'] ||
  mongoose.model<ICommunityAlias>('CommunityAlias', CommunityAliasSchema)
