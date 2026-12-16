import mongoose, { Schema, Document, Model } from 'mongoose'
import { defaultSchemaOptions } from './schemaOptions.js'

/**
 * Admin-set SureSend tags for leads from one page or group of pages
 * (Admin > Lead Tags). Which pages a rule covers comes from `kind` + `key`;
 * see services/pageLeadTags.ts.
 */
export type LeadTagRuleKind = 'city' | 'niche' | 'neighborhood' | 'shul' | 'path'

export interface ILeadTagRule extends Document {
  kind: LeadTagRuleKind
  /** City slug, niche slug, "city/neighborhood", synagogue slug, or a page path. */
  key: string
  /** What the admin picked, e.g. "Weston" or "Pool Homes (every city)". */
  label: string
  tags: string[]
  /** Form groups the rule applies to (see FORM_GROUPS); empty = every form. */
  forms: string[]
  /** Sorted forms joined by ",": part of the unique key, so one page can have a rule per form. */
  formsKey: string
  /** SureSend user to assign new / unassigned leads from this page to. */
  assignedUserId?: string
  assignedUserName?: string
  updatedAt: Date
}

const LeadTagRuleSchema = new Schema<ILeadTagRule>(
  {
    kind: {
      type: String,
      required: true,
      enum: ['city', 'niche', 'neighborhood', 'shul', 'path'],
    },
    key: { type: String, required: true, maxlength: 200 },
    label: { type: String, required: true, maxlength: 120 },
    tags: { type: [String], default: [] },
    forms: { type: [String], default: [] },
    formsKey: { type: String, default: '' },
    assignedUserId: { type: String },
    assignedUserName: { type: String },
  },
  {
    timestamps: true,
    ...defaultSchemaOptions,
  },
)

LeadTagRuleSchema.index({ kind: 1, key: 1, formsKey: 1 }, { unique: true })

export const LeadTagRuleModel: Model<ILeadTagRule> =
  mongoose.models['LeadTagRule'] ||
  mongoose.model<ILeadTagRule>('LeadTagRule', LeadTagRuleSchema)
