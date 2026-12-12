import { Schema, model, type InferSchemaType } from 'mongoose'

/**
 * Rich page content for one curated subdivision / community label.
 *
 * Keyed by `slug` (NOT by group id): the curation rebuild wipes and
 * recreates mls_subdivision_groups, but the slug derives from the label,
 * so content survives rebuilds as long as the label stays the same.
 *
 * Hierarchy: a subdivision belongs to exactly one club, which belongs to one
 * city. The public page is `/{city}/{club}/{subdivision-slug}`. `clubId` is
 * the parent link; `cities[]` mirrors the curation group's city list so the
 * search-page picker can still show the chip under each city.
 *
 * The public page renders the club-style rich layout when a published
 * document exists, and the enhanced default layout otherwise.
 */
const SubdivisionContentSchema = new Schema(
  {
    /** URL slug, matches the final segment of /{city}/{club}/{slug}. */
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    /** Display name — mirrors the curation group's label. */
    label: { type: String, required: true, trim: true },
    /**
     * Parent club. Required for the public nested page to resolve — a
     * subdivision with no club has no canonical URL.
     */
    clubId: { type: Schema.Types.ObjectId, ref: 'Club', index: true },
    /**
     * Cities this subdivision shows under. Kept in sync with the curation
     * group's cities[] from the admin editor.
     */
    cities: { type: [String], default: [], index: true },
    description: { type: String },
    imageUrl: { type: String },
    guideTitle: { type: String },
    guideContent: { type: String },
    amenities: { type: [String], default: [] },
    /** Admin-drawn include polygon — [ring][point] with [lng, lat] pairs. */
    boundary: { type: Schema.Types.Mixed },
    /** Admin-drawn exclude polygon(s). */
    excludeBoundary: { type: Schema.Types.Mixed },
    featured: { type: Boolean, default: false },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    orderIndex: { type: Number, default: 0 },
    metaTitle: { type: String },
    metaDescription: { type: String },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: 'subdivision_contents' }
)

SubdivisionContentSchema.index({ status: 1, cities: 1 })
SubdivisionContentSchema.index({ clubId: 1, status: 1, orderIndex: 1 })

export type SubdivisionContentDoc = InferSchemaType<typeof SubdivisionContentSchema> & {
  _id: { toString(): string }
}

export const SubdivisionContentModel = model(
  'SubdivisionContent',
  SubdivisionContentSchema
)
