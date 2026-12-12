import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const CommunityAliasSchema = new Schema({
    cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    citySlug: { type: String, required: true },
    cityName: { type: String, required: true },
    variantName: { type: String, required: true },
    variantSlug: { type: String, required: true },
    variantListingCount: { type: Number, default: 0 },
    canonicalName: { type: String, required: true },
    canonicalSlug: { type: String, required: true },
    canonicalListingCount: { type: Number, default: 0 },
    mergeType: {
        type: String,
        enum: ['strip-phase', 'strip-section', 'strip-unit', 'expand-abbreviation', 'strip-then-expand', 'manual'],
        required: true,
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending',
    },
    autoDetectedAt: { type: Date },
    approvedAt: { type: Date },
    rejectedAt: { type: Date },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
/** One canonical per variant per city */
CommunityAliasSchema.index({ citySlug: 1, variantSlug: 1 }, { unique: true });
/** Admin list sorted by listing count */
CommunityAliasSchema.index({ status: 1, variantListingCount: -1 });
/** Fast canonical-map lookups: fetch all approved aliases */
CommunityAliasSchema.index({ status: 1 });
export const CommunityAliasModel = mongoose.models['CommunityAlias'] ||
    mongoose.model('CommunityAlias', CommunityAliasSchema);
//# sourceMappingURL=CommunityAlias.js.map