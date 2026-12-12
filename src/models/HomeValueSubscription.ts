import crypto from 'node:crypto'
import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'
import type { CmaComparable } from '../services/cma.js'

export type HomeValueSubscriptionStatus = 'active' | 'unsubscribed' | 'failed'

export interface IHomeValueAddress {
  fullText?: string
  streetNumber?: string
  streetName?: string
  streetSuffix?: string
  unitNumber?: string
  city?: string
  zip?: string
  state?: string
}

export interface IHomeValueDetails {
  propertyType?: string
  numBedrooms?: number
  numBathrooms?: number
  sqft?: number
  yearBuilt?: number
  swimmingPool?: string
}

export interface IHomeValueSubscription extends Document {
  email: string
  name?: string
  phone?: string
  /** SiteUser._id when the valuation was saved while signed in. */
  siteUserId?: string
  /** Lowercased email + normalized address key for active-row uniqueness. */
  normalizedAddress: string
  address: IHomeValueAddress
  details: IHomeValueDetails
  lat?: number
  long?: number
  lastValue?: number
  lastLow?: number
  lastHigh?: number
  lastComparables?: CmaComparable[]
  /** Token for the latest CMA report snapshot (/cma/:token). */
  lastReportToken?: string
  lastSentAt?: Date
  nextSendAt: Date
  /** When false, only the one-time report is sent; biweekly cron skips this row. */
  biweeklyOptIn?: boolean
  optInAt: Date
  unsubscribedAt?: Date | null
  status: HomeValueSubscriptionStatus
  suresendLeadId?: string
  unsubscribeToken: string
  lastError?: string
  createdAt: Date
  updatedAt: Date
}

export function normalizeHomeValueAddress(address: IHomeValueAddress): string {
  const parts = [
    address.streetNumber,
    address.streetName,
    address.streetSuffix,
    address.unitNumber,
    address.city,
    address.zip,
    address.state ?? 'FL',
  ]
    .map((p) => String(p || '').trim().toLowerCase())
    .filter(Boolean)
  if (parts.length) return parts.join('|')
  return String(address.fullText || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

const ComparableSchema = new Schema(
  {
    mlsNumber: String,
    address: String,
    soldPrice: Number,
    beds: Number,
    baths: Number,
    sqft: Number,
    soldDate: String,
    distanceMi: Number,
    photoUrl: String,
    score: Number,
  },
  { _id: false },
)

const HomeValueSubscriptionSchema = new Schema<IHomeValueSubscription>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, trim: true },
    phone: { type: String, trim: true },
    siteUserId: { type: String, trim: true, index: true },
    normalizedAddress: { type: String, required: true },
    address: {
      fullText: String,
      streetNumber: String,
      streetName: String,
      streetSuffix: String,
      unitNumber: String,
      city: String,
      zip: String,
      state: String,
    },
    details: {
      propertyType: String,
      numBedrooms: Number,
      numBathrooms: Number,
      sqft: Number,
      yearBuilt: Number,
      swimmingPool: String,
    },
    lat: Number,
    long: Number,
    lastValue: Number,
    lastLow: Number,
    lastHigh: Number,
    lastComparables: [ComparableSchema],
    lastReportToken: String,
    lastSentAt: Date,
    nextSendAt: { type: Date, required: true },
    biweeklyOptIn: { type: Boolean, default: false },
    optInAt: { type: Date, required: true, default: Date.now },
    unsubscribedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['active', 'unsubscribed', 'failed'],
      required: true,
      default: 'active',
    },
    suresendLeadId: String,
    unsubscribeToken: {
      type: String,
      required: true,
      default: () => crypto.randomBytes(24).toString('hex'),
    },
    lastError: String,
  },
  {
    timestamps: true,
    collection: 'home_value_subscriptions',
    ...defaultSchemaOptions,
  },
)

HomeValueSubscriptionSchema.index({ status: 1, nextSendAt: 1 })
HomeValueSubscriptionSchema.index({ unsubscribeToken: 1 }, { unique: true })
HomeValueSubscriptionSchema.index(
  { email: 1, normalizedAddress: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
  },
)

export const HomeValueSubscriptionModel: Model<IHomeValueSubscription> =
  mongoose.models['HomeValueSubscription'] ||
  mongoose.model<IHomeValueSubscription>(
    'HomeValueSubscription',
    HomeValueSubscriptionSchema,
  )
