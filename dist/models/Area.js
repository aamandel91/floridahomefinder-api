import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const RepliersFiltersSchema = new Schema({
    city: { type: [String], default: undefined },
    area: { type: [String], default: undefined },
    neighborhood: { type: [String], default: undefined },
    zip: { type: [String], default: undefined },
    map: { type: Schema.Types.Mixed, default: undefined },
    minPrice: { type: Number },
    maxPrice: { type: Number },
    minBeds: { type: Number },
    maxBeds: { type: Number },
    minBaths: { type: Number },
    maxBaths: { type: Number },
    class: { type: [String], default: undefined },
    propertyType: { type: [String], default: undefined },
    status: { type: [String], default: undefined },
    sortBy: { type: String },
}, { _id: false });
const AreaSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    county: { type: String },
    description: { type: String },
    imageUrl: { type: String },
    guideContent: { type: String },
    guideTitle: { type: String },
    boundary: { type: Schema.Types.Mixed },
    excludeBoundary: { type: Schema.Types.Mixed },
    features: { type: [String], default: [] },
    repliersFilters: { type: RepliersFiltersSchema, default: {} },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    metaTitle: { type: String },
    metaDescription: { type: String },
}, {
    timestamps: true,
    collection: 'areas',
    ...defaultSchemaOptions,
});
AreaSchema.index({ slug: 1 });
AreaSchema.index({ status: 1, orderIndex: 1 });
AreaSchema.index({ featured: 1 });
/**
 * Registered once under the legacy name so both `Area` and `City` resolve to
 * the same model instance (Mongoose throws on duplicate model registration).
 */
export const AreaModel = mongoose.models['Area'] ||
    mongoose.models['City'] ||
    mongoose.model('Area', AreaSchema);
/** Admin-managed city — same documents as `AreaModel`. */
export const CityModel = AreaModel;
export { AreaSchema };
//# sourceMappingURL=Area.js.map