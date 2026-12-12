import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const NeighborhoodStatsSchema = new Schema({
    activeCount: { type: Number, default: 0 },
    minPrice: { type: Number },
    maxPrice: { type: Number },
    medianPrice: { type: Number },
    avgPricePerSqft: { type: Number },
    minSqft: { type: Number },
    maxSqft: { type: Number },
    minBeds: { type: Number },
    maxBeds: { type: Number },
    avgHoa: { type: Number },
    statsUpdatedAt: { type: Date },
}, { _id: false });
const NeighborhoodSchema = new Schema({
    name: { type: String, required: true },
    activeCount: { type: Number, default: 0 },
    clubTier: { type: Number, enum: [1, 2, null], default: null },
    stats: { type: NeighborhoodStatsSchema },
}, { _id: false });
const CitySchema = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    county: { type: String, required: true },
    state: { type: String, required: true, default: 'Florida' },
    lat: { type: Number },
    lng: { type: Number },
    listingCount: { type: Number, default: 0 },
    listingCountUpdatedAt: { type: Date },
    zipCodes: { type: [String], default: [] },
    neighborhoods: { type: [NeighborhoodSchema], default: [] },
    subTypeCounts: { type: Schema.Types.Mixed, default: {} },
    subTypeMedianPrices: { type: Schema.Types.Mixed, default: {} },
    pageDataUpdatedAt: { type: Date },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    status: { type: String, enum: ['draft', 'published'], default: 'published' },
    metaTitle: { type: String },
    metaDescription: { type: String },
}, {
    timestamps: true,
    collection: 'cities',
    ...defaultSchemaOptions,
});
CitySchema.index({ slug: 1 });
CitySchema.index({ status: 1, county: 1, orderIndex: 1 });
CitySchema.index({ featured: 1 });
CitySchema.index({ county: 1 });
/**
 * The MLS city page-data model. Registered as `MlsCity` so it cannot be
 * confused with the admin-managed `City` (Area.ts).
 */
export const MlsCityModel = mongoose.models['MlsCity'] ||
    mongoose.model('MlsCity', CitySchema);
export { CitySchema as MlsCitySchema };
//# sourceMappingURL=City.js.map