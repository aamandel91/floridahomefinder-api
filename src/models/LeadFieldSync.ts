import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Per-lead state for the "FHF | ..." SureSend custom-field sync.
 *
 * Holds the event-stamped facts that are not stored anywhere else (last
 * activity and its type, email open/click times, last tour request), a
 * `dirty` flag set whenever the lead does something, and the hash of the
 * last payload written so unchanged leads are never re-sent.
 */
export interface ILeadFieldSync extends Document {
  email: string
  dirty: boolean
  lastActivityAt?: Date
  lastActivityType?: string
  emailLastOpenedAt?: Date
  emailLastClickedAt?: Date
  lastTourRequest?: { label: string; at: Date }
  /** Cached SureSend person id (saves a search per sync). */
  personId?: string
  lastPayloadHash?: string
  syncedAt?: Date
  createdAt: Date
  updatedAt: Date
}

const LeadFieldSyncSchema = new Schema<ILeadFieldSync>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    dirty: { type: Boolean, default: true },
    lastActivityAt: { type: Date },
    lastActivityType: { type: String },
    emailLastOpenedAt: { type: Date },
    emailLastClickedAt: { type: Date },
    lastTourRequest: {
      type: new Schema({ label: String, at: Date }, { _id: false }),
    },
    personId: { type: String },
    lastPayloadHash: { type: String },
    syncedAt: { type: Date },
  },
  {
    timestamps: true,
    collection: 'lead_field_sync',
    ...defaultSchemaOptions,
  },
)

LeadFieldSyncSchema.index({ email: 1 }, { unique: true })
LeadFieldSyncSchema.index({ dirty: 1, updatedAt: 1 })

export const LeadFieldSyncModel: Model<ILeadFieldSync> =
  mongoose.models['LeadFieldSync'] ||
  mongoose.model<ILeadFieldSync>('LeadFieldSync', LeadFieldSyncSchema)
