import { Schema, model, type InferSchemaType } from 'mongoose'

/**
 * One curated subdivision / community chip for the search-area picker.
 * Admin can later edit label / raw[] / hidden without re-running OpenAI.
 *
 * `clubId` is the parent club for the public /{city}/{club}/{subdivision}
 * hierarchy. The curation rebuild preserves it (matched by label) so a
 * rebuild does not orphan authored subdivisions.
 */
const MlsSubdivisionGroupSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, index: true },
    raw: { type: [String], default: [] },
    /**
     * How listings are matched to this subdivision when created in admin.
     * `map` — boundary polygon on the content doc; `rules` — rawRules below.
     * Legacy rows omit this and rely on `raw[]` spellings.
     */
    definitionType: {
      type: String,
      enum: ['map', 'rules'],
    },
    /** MLS neighborhood text rules (e.g. contains "boca") scoped by `cities[]`. */
    rawRules: {
      type: [
        {
          op: { type: String, enum: ['contains'], default: 'contains' },
          value: { type: String, trim: true },
        },
      ],
      default: [],
    },
    confidence: {
      type: String,
      enum: ['rule', 'llm', 'reviewed', 'manual'],
      default: 'rule',
    },
    /** Parent club for the nested public page. */
    clubId: { type: Schema.Types.ObjectId, ref: 'Club', index: true },
    /** When true, excluded from the picker (zone codes, junk, admin suppress). */
    hidden: { type: Boolean, default: false, index: true },
    /**
     * Cities where any raw MLS spelling appeared at curation time.
     * Powers the Subdivision / Community picker when a city filter is set.
     */
    cities: { type: [String], default: [], index: true },
    activeCount: { type: Number, default: 0 },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: 'mls_subdivision_groups' }
)

MlsSubdivisionGroupSchema.index({ raw: 1 })
MlsSubdivisionGroupSchema.index({ hidden: 1, label: 1 })
MlsSubdivisionGroupSchema.index({ hidden: 1, cities: 1, label: 1 })
MlsSubdivisionGroupSchema.index({ clubId: 1, hidden: 1, label: 1 })

export type MlsSubdivisionGroupDoc = InferSchemaType<typeof MlsSubdivisionGroupSchema> & {
  _id: { toString(): string }
}

MlsSubdivisionGroupSchema.pre('validate', function validateDefinition() {
  const dt = this.definitionType as string | undefined
  if (dt === 'map') return
  if (dt === 'rules') {
    const rules = (this.rawRules as Array<{ value?: string }> | undefined) ?? []
    const hasRule = rules.some((r) => String(r?.value ?? '').trim())
    if (!hasRule) {
      this.invalidate('rawRules', 'rules definition requires at least one rule')
    }
    return
  }
  const raw = (this.raw as string[] | undefined) ?? []
  if (!raw.length) {
    this.invalidate('raw', 'raw must include at least one MLS spelling')
  }
})

export const MlsSubdivisionGroupModel = model(
  'MlsSubdivisionGroup',
  MlsSubdivisionGroupSchema
)
