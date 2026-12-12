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
const ClubSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    areaId: {
        type: Schema.Types.ObjectId,
        ref: 'Area',
        required: true,
        index: true,
    },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },
    imageUrl: { type: String },
    guideContent: { type: String },
    guideTitle: { type: String },
    amenities: { type: [String], default: [] },
    boundary: { type: Schema.Types.Mixed },
    excludeBoundary: { type: Schema.Types.Mixed },
    repliersFilters: { type: RepliersFiltersSchema, default: {} },
    featured: { type: Boolean, default: false },
    orderIndex: { type: Number, default: 0 },
    tier: { type: Number, enum: [1, 2, null], default: null },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    membershipRequired: { type: String, enum: ['mandatory', 'optional', 'social-required'] },
    membershipType: { type: String, enum: ['equity', 'non-equity', 'member-owned'] },
    duesRange: { type: String },
    metaTitle: { type: String },
    metaDescription: { type: String },
    heroMedia: { type: Schema.Types.Mixed },
    aiSummary: { type: String },
    keyFacts: { type: Schema.Types.Mixed },
    highlights: { type: Schema.Types.Mixed, default: [] },
    videos: { type: Schema.Types.Mixed, default: [] },
    gallery: { type: Schema.Types.Mixed, default: [] },
    feeRows: { type: Schema.Types.Mixed, default: [] },
    feesVerifiedOn: { type: String },
    feesSource: { type: String },
    amenityDetails: { type: Schema.Types.Mixed, default: [] },
    nearbyPlaces: { type: Schema.Types.Mixed, default: [] },
    schools: { type: Schema.Types.Mixed, default: [] },
    faqs: { type: Schema.Types.Mixed, default: [] },
    prosCons: { type: Schema.Types.Mixed },
    bestFor: { type: String },
    gateAddress: { type: String },
    gateCoords: { type: Schema.Types.Mixed },
    lastReviewedAt: { type: String },
    sourcesNote: { type: String },
    documents: { type: Schema.Types.Mixed, default: [] },
    subPages: { type: Schema.Types.Mixed, default: [] },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
ClubSchema.index({ slug: 1 });
ClubSchema.index({ areaId: 1, status: 1, orderIndex: 1 });
ClubSchema.index({ featured: 1 });
/** `cityId` is an alias of the stored `areaId` field. */
ClubSchema.virtual('cityId').get(function () {
    return this.areaId;
});
export const ClubModel = mongoose.models['Club'] || mongoose.model('Club', ClubSchema);
//# sourceMappingURL=Club.js.map