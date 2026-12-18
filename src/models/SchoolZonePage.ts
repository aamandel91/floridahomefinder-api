import mongoose, { Schema, Model } from 'mongoose'
import type { SchoolLevel } from '../lib/schoolNames.js'

/**
 * One school attendance zone page at /{city}/schools/{slug}, built from the
 * MLS school fields (raw.ElementarySchool, raw.MiddleOrJuniorSchool,
 * raw.HighSchool) on active listings and the last 2 years of sales
 * (Andy 2026-12-18). Its homes are the listings whose MLS record names the
 * school, in any city. When the school is also in the LiveBy school index,
 * the page keeps that page's URL and rating (one page per school).
 *
 * On/off, intro and Google text are the city's `schoolPages` settings for
 * this URL (Admin > ZIP & School Pages).
 */
export interface ISchoolZonePage {
  _id: mongoose.Types.ObjectId
  /** Grouping keys "county|level|words" this page covers (more than one after a merge). */
  keys: string[]
  county: string
  level: SchoolLevel
  /** Display name, e.g. "Park Trails Elementary School". */
  name: string
  /** A person renamed it: the sync keeps the name. */
  nameLocked: boolean
  citySlug: string
  cityName: string
  slug: string
  /** LiveBy school index slug when the school is there (same URL). */
  liveBySlug?: string | null
  /** Exact MLS spellings, for the listings search. */
  mlsNames: string[]
  /** MLS cities those spellings were filed under, with homes counts. */
  cities: Array<{ name: string; active: number; sold: number }>
  activeCount: number
  /** Sales in the last 24 months. */
  soldCount24m: number
  /** Enough homes for a page: 3+ for a known school, 10+ for one only the MLS names. */
  hasPage: boolean
  /** Addresses of pages merged into this one: they redirect here. */
  formerSlugs?: Array<{ citySlug: string; slug: string }>
  statsUpdatedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const SchoolZonePageSchema = new Schema<ISchoolZonePage>(
  {
    keys: { type: [String], default: [] },
    county: { type: String, required: true },
    level: { type: String, enum: ['elementary', 'middle', 'high'], required: true },
    name: { type: String, required: true, trim: true },
    nameLocked: { type: Boolean, default: false },
    citySlug: { type: String, required: true },
    cityName: { type: String, required: true },
    slug: { type: String, required: true },
    liveBySlug: { type: String, default: null },
    mlsNames: { type: [String], default: [] },
    cities: { type: [{ _id: false, name: String, active: Number, sold: Number }], default: [] },
    activeCount: { type: Number, default: 0 },
    soldCount24m: { type: Number, default: 0 },
    hasPage: { type: Boolean, default: false },
    formerSlugs: { type: [{ _id: false, citySlug: String, slug: String }], default: [] },
    statsUpdatedAt: { type: Date },
  },
  { collection: 'school_zone_pages', timestamps: true },
)

SchoolZonePageSchema.index({ citySlug: 1, slug: 1 }, { unique: true })
SchoolZonePageSchema.index({ keys: 1 }, { unique: true })
SchoolZonePageSchema.index({ hasPage: 1, citySlug: 1 })
SchoolZonePageSchema.index({ 'formerSlugs.citySlug': 1, 'formerSlugs.slug': 1 })

export const SchoolZonePageModel: Model<ISchoolZonePage> =
  mongoose.models['SchoolZonePage'] || mongoose.model<ISchoolZonePage>('SchoolZonePage', SchoolZonePageSchema)
