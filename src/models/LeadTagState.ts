import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Per-lead applied-tag state (Zillow-parity rule tags).
 *
 * One document per (email, tag): makes "apply each tag once" enforceable,
 * carries the 30-day expiry for the rule-based tags, and remembers what a
 * retrigger should refresh instead of duplicating notes.
 *
 * Action tags (Requested Home Value, Viewing Rentals, ...) persist —
 * expiresAt stays null. Rule tags (Reengaged Buyer, Specific Home Interest,
 * Browsing New Area) expire 30 days after the last trigger; the daily sweep
 * (services/leadTags.ts → removeExpiredLeadTags) removes them from SureSend
 * and deletes the state doc. The Mongo TTL purges a week after expiry as a
 * safety net if the sweep is ever down.
 */
export interface ILeadTagState extends Document {
  email: string
  userId?: mongoose.Types.ObjectId
  tag: string
  appliedAt: Date
  /** null → persistent action tag; set → sweep removes after this instant. */
  expiresAt?: Date | null
  lastTriggerAt: Date
  /** Trigger context (zip, mlsNumber, view count) for refreshes/audits. */
  metadata?: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const LeadTagStateSchema = new Schema<ILeadTagState>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser' },
    tag: { type: String, required: true },
    appliedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: null },
    lastTriggerAt: { type: Date, required: true, default: Date.now },
    metadata: { type: Schema.Types.Mixed },
  },
  {
    timestamps: true,
    collection: 'lead_tag_states',
    ...defaultSchemaOptions,
  },
)

LeadTagStateSchema.index({ email: 1, tag: 1 }, { unique: true })
// The sweep queries expiresAt; this TTL index doubles as the safety net,
// purging a week after expiry (the sweep removes from SureSend first).
LeadTagStateSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 7 * 24 * 60 * 60, sparse: true },
)

export const LeadTagStateModel: Model<ILeadTagState> =
  mongoose.models['LeadTagState'] ||
  mongoose.model<ILeadTagState>('LeadTagState', LeadTagStateSchema)
