import mongoose, { Schema, Model } from 'mongoose'

/**
 * One neighborhood page at /{city}/{slug}, built from MLS neighborhood names.
 *
 * The nightly sync suggests pages (several MLS spellings merged under one
 * name) and refreshes their stats. A person reviews each one in admin:
 * rename, merge, split, drop or approve. Only approved pages are public, and
 * only approved pages that meet the price and inventory floors are indexed
 * (a write-up is optional).
 */
export type NeighborhoodPageStatus = 'suggested' | 'approved' | 'excluded'
export type NeighborhoodWriteUpStatus = 'none' | 'draft' | 'approved'
/** 'building' = a condo building (or tower complex), with its own price floor. */
export type NeighborhoodPageKind = 'neighborhood' | 'building'

export interface INeighborhoodPage {
  _id: mongoose.Types.ObjectId
  citySlug: string
  cityName: string
  county?: string
  /** Display name, e.g. "Boca Raton Square". */
  name: string
  slug: string
  /** Exact MLS address.neighborhood spellings this page covers. */
  mlsNames: string[]
  /** Spellings found after approval that look like this page; shown for review, not used yet. */
  newMlsNames: string[]
  status: NeighborhoodPageStatus
  kind: NeighborhoodPageKind
  /** An old Sierra condo page that ranked in Google: built whatever its price (Andy 2026-12-16). */
  legacySierra?: boolean
  /**
   * The master community this page sits under (Heron Bay over Heron Bay East,
   * The Falls at Heron Bay, ...). It may be in another city. A master page
   * shows its own homes plus every sub-neighborhood's, and links to each
   * approved one (Andy 2026-12-17). One level only.
   */
  parentId?: mongoose.Types.ObjectId | null
  /**
   * Who put this page under its master: 'auto' = the nightly sync read it
   * from the MLS names (and may move it again); 'admin' = a person (or a
   * master's match words), which the sync never changes.
   */
  parentSource?: 'auto' | 'admin' | null
  /** A master the nightly sync made from a name inside other names ("Polo Club"). */
  autoMaster?: boolean
  /** Its key in the sync's grouping, so a rename in admin keeps the same page. */
  autoMasterKey?: string
  /**
   * A sub-neighborhood keeps its own page when true; when false its URL
   * redirects to the master (AgentLoft's merge). Andy 2026-12-18: one page
   * per master for now, so every sub is false.
   */
  ownPage?: boolean
  /**
   * A master's match words: a new MLS name containing one (in a city the
   * group covers) goes under this master by itself, without its own page.
   * Empty = the master's name.
   */
  matchWords?: string[]
  /**
   * A sub-neighborhood drawn on the map in admin (Andy 2026-12-18): its homes
   * are the ones inside this outline, not MLS names. `[lng, lat]` rings, the
   * first ring is the outline. Always has its own page under its master.
   */
  boundary?: [number, number][][] | null
  /** Old addresses (merged-away pages, renamed URLs) that redirect here. */
  formerSlugs?: Array<{ citySlug: string; slug: string }>
  activeCount: number
  soldCount12m: number
  medianSoldPrice12m: number | null
  /** Building floor window (24 months by default; see condo building settings). */
  soldCountLong: number
  medianSoldPriceLong: number | null
  /** MLS sales filed as style Condominium in the long window (Repliers count). */
  condoSalesLong: number
  statsUpdatedAt?: Date
  writeUp?: string
  writeUpStatus: NeighborhoodWriteUpStatus
  /** Google title for this page only; empty = the SEO Titles default. Tokens like {COUNT} work. */
  seoTitle?: string
  /** Meta description for this page only; empty = the SEO Titles default. */
  seoDescription?: string
  reviewedBy?: string
  reviewedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const NeighborhoodPageSchema = new Schema<INeighborhoodPage>(
  {
    citySlug: { type: String, required: true },
    cityName: { type: String, required: true },
    county: { type: String },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true },
    mlsNames: { type: [String], default: [] },
    newMlsNames: { type: [String], default: [] },
    status: { type: String, enum: ['suggested', 'approved', 'excluded'], default: 'suggested' },
    kind: { type: String, enum: ['neighborhood', 'building'], default: 'neighborhood' },
    legacySierra: { type: Boolean, default: false },
    parentId: { type: Schema.Types.ObjectId, default: null },
    parentSource: { type: String, enum: ['auto', 'admin', null], default: null },
    autoMaster: { type: Boolean, default: false },
    autoMasterKey: { type: String },
    ownPage: { type: Boolean, default: false },
    matchWords: { type: [String], default: [] },
    boundary: { type: Schema.Types.Mixed, default: null },
    formerSlugs: { type: [{ _id: false, citySlug: String, slug: String }], default: [] },
    activeCount: { type: Number, default: 0 },
    soldCount12m: { type: Number, default: 0 },
    medianSoldPrice12m: { type: Number, default: null },
    soldCountLong: { type: Number, default: 0 },
    medianSoldPriceLong: { type: Number, default: null },
    condoSalesLong: { type: Number, default: 0 },
    statsUpdatedAt: { type: Date },
    writeUp: { type: String },
    writeUpStatus: { type: String, enum: ['none', 'draft', 'approved'], default: 'none' },
    seoTitle: { type: String, trim: true },
    seoDescription: { type: String, trim: true },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
  },
  { collection: 'neighborhood_pages', timestamps: true },
)

NeighborhoodPageSchema.index({ citySlug: 1, slug: 1 }, { unique: true })
NeighborhoodPageSchema.index({ citySlug: 1, mlsNames: 1 })
NeighborhoodPageSchema.index({ status: 1, medianSoldPrice12m: -1 })
NeighborhoodPageSchema.index({ parentId: 1 })
NeighborhoodPageSchema.index({ 'formerSlugs.citySlug': 1, 'formerSlugs.slug': 1 })

export const NeighborhoodPageModel: Model<INeighborhoodPage> =
  mongoose.models['NeighborhoodPage'] || mongoose.model<INeighborhoodPage>('NeighborhoodPage', NeighborhoodPageSchema)
