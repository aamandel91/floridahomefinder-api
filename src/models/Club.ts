import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'
import type { IRepliersFilters } from './Area.js'
import type { ClubMembershipRequired, ClubMembershipType } from '../types/club.js'
import type {
  ClubAmenityDetail,
  ClubDocument,
  ClubFaq,
  ClubFeeRow,
  ClubGalleryImage,
  ClubHeroMedia,
  ClubHighlight,
  ClubKeyFacts,
  ClubNearbyPlace,
  ClubProsCons,
  ClubSchool,
  ClubSubPage,
  ClubVideo,
} from '../types/clubContent.js'

export type ClubStatus = 'draft' | 'published'

export interface IClub extends Document {
  orgId?: mongoose.Types.ObjectId
  /** Parent city. Stored as `areaId` for backward compatibility. */
  areaId: mongoose.Types.ObjectId
  name: string
  slug: string
  description?: string
  imageUrl?: string
  guideContent?: string
  guideTitle?: string
  amenities: string[]
  boundary?: [number, number][][]
  excludeBoundary?: [number, number][][]
  repliersFilters: IRepliersFilters
  /** SEO priority tier. 1 = flagship (e.g. Boca West); 2 = secondary; null = unclassified. */
  tier?: 1 | 2 | null
  featured: boolean
  orderIndex: number
  status: ClubStatus
  membershipRequired?: ClubMembershipRequired
  membershipType?: ClubMembershipType
  duesRange?: string
  metaTitle?: string
  metaDescription?: string
  heroMedia?: ClubHeroMedia
  aiSummary?: string
  keyFacts?: ClubKeyFacts
  highlights?: ClubHighlight[]
  videos?: ClubVideo[]
  gallery?: ClubGalleryImage[]
  feeRows?: ClubFeeRow[]
  feesVerifiedOn?: string
  feesSource?: string
  amenityDetails?: ClubAmenityDetail[]
  nearbyPlaces?: ClubNearbyPlace[]
  schools?: ClubSchool[]
  faqs?: ClubFaq[]
  prosCons?: ClubProsCons
  bestFor?: string
  gateAddress?: string
  gateCoords?: { lat: number; lng: number }
  lastReviewedAt?: string
  sourcesNote?: string
  documents?: ClubDocument[]
  subPages?: ClubSubPage[]
  createdAt: Date
  updatedAt: Date
}

const RepliersFiltersSchema = new Schema(
  {
    city: { type: [String], default: undefined },
    area: { type: [String], default: undefined },
    neighborhood: { type: [String], default: undefined },
    zip: { type: [String], default: undefined },
    map: { type: Schema.Types.Mixed, default: undefined },
    minPrice: { type: Number },
    maxPrice: { type: Number },
    minBeds: { type: Number },
    maxBeds: { type: Number },
    minBaths: { type: Number },
    maxBaths: { type: Number },
    class: { type: [String], default: undefined },
    propertyType: { type: [String], default: undefined },
    status: { type: [String], default: undefined },
    sortBy: { type: String },
  },
  { _id: false },
)

const ClubSchema = new Schema<IClub>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    areaId: {
      type: Schema.Types.ObjectId,
      ref: 'Area',
      required: true,
      index: true,
    },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },
    imageUrl: { type: String },
    guideContent: { type: String },
    guideTitle: { type: String },
    amenities: { type: [String], default: [] },
    boundary: { type: Schema.Types.Mixed },
    excludeBoundary: { type: Schema.Types.Mixed },
    repliersFilters: { type: RepliersFiltersSchema, default: {} },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    tier: { type: Number, enum: [1, 2, null], default: null },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    membershipRequired: { type: String, enum: ['mandatory', 'optional', 'social-required'] },
    membershipType: { type: String, enum: ['equity', 'non-equity', 'member-owned'] },
    duesRange: { type: String },
    metaTitle: { type: String },
    metaDescription: { type: String },
    heroMedia: { type: Schema.Types.Mixed },
    aiSummary: { type: String },
    keyFacts: { type: Schema.Types.Mixed },
    highlights: { type: Schema.Types.Mixed, default: [] },
    videos: { type: Schema.Types.Mixed, default: [] },
    gallery: { type: Schema.Types.Mixed, default: [] },
    feeRows: { type: Schema.Types.Mixed, default: [] },
    feesVerifiedOn: { type: String },
    feesSource: { type: String },
    amenityDetails: { type: Schema.Types.Mixed, default: [] },
    nearbyPlaces: { type: Schema.Types.Mixed, default: [] },
    schools: { type: Schema.Types.Mixed, default: [] },
    faqs: { type: Schema.Types.Mixed, default: [] },
    prosCons: { type: Schema.Types.Mixed },
    bestFor: { type: String },
    gateAddress: { type: String },
    gateCoords: { type: Schema.Types.Mixed },
    lastReviewedAt: { type: String },
    sourcesNote: { type: String },
    documents: { type: Schema.Types.Mixed, default: [] },
    subPages: { type: Schema.Types.Mixed, default: [] },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

ClubSchema.index({ slug: 1 })
ClubSchema.index({ areaId: 1, status: 1, orderIndex: 1 })
ClubSchema.index({ featured: 1 })

/** `cityId` is an alias of the stored `areaId` field. */
ClubSchema.virtual('cityId').get(function (this: IClub) {
  return this.areaId
})

export const ClubModel: Model<IClub> =
  mongoose.models['Club'] || mongoose.model<IClub>('Club', ClubSchema)
