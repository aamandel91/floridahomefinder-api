import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * One reverse-prospecting match: this lead fits this listing at this price.
 *
 * The unique (email, mlsNumber, listPrice) index is the dedupe: the same home
 * never alerts the same lead twice unless its price changes (a price drop is
 * a new key). Dry-run hits are stored too, so a dry week shows exactly what
 * agents would have received; `delivered` marks the ones written to SureSend.
 */
export interface IReverseProspectHit extends Document {
  email: string
  mlsNumber: string
  listPrice: number
  trigger: 'new' | 'price_drop'
  /** Why the lead fits, one short line per source ("Saved search: Boca 4 bed"). */
  reasons: string[]
  sources: Array<'fhf_saved_search' | 'fhf_browsing' | 'ruuster_saved_search' | 'fhf_investor'>
  address?: string
  /** YYYY-MM-DD (America/New_York) of the run that found it. */
  runDay: string
  personId?: string
  assignedUserId?: string
  delivered: boolean
  createdAt: Date
  updatedAt: Date
}

const ReverseProspectHitSchema = new Schema<IReverseProspectHit>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    mlsNumber: { type: String, required: true },
    listPrice: { type: Number, required: true },
    trigger: { type: String, enum: ['new', 'price_drop'], required: true },
    reasons: { type: [String], default: [] },
    sources: { type: [String], default: [] },
    address: { type: String },
    runDay: { type: String, required: true },
    personId: { type: String },
    assignedUserId: { type: String },
    delivered: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'reverse_prospect_hits', ...defaultSchemaOptions },
)

ReverseProspectHitSchema.index({ email: 1, mlsNumber: 1, listPrice: 1 }, { unique: true })
ReverseProspectHitSchema.index({ runDay: -1 })
ReverseProspectHitSchema.index({ assignedUserId: 1, createdAt: -1 })

export const ReverseProspectHitModel: Model<IReverseProspectHit> =
  (mongoose.models['ReverseProspectHit'] as Model<IReverseProspectHit>) ||
  mongoose.model<IReverseProspectHit>('ReverseProspectHit', ReverseProspectHitSchema)
