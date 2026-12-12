import crypto from 'node:crypto';
import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const ComparableSchema = new Schema({
    mlsNumber: String,
    address: String,
    soldPrice: Number,
    beds: Number,
    baths: Number,
    sqft: Number,
    soldDate: String,
    distanceMi: Number,
    photoUrl: String,
    score: Number,
}, { _id: false });
const SearchSchema = new Schema({
    radiusMiles: Number,
    soldMonths: Number,
    livingAreaPct: Number,
    widened: [String],
    minComps: Number,
    maxComps: Number,
}, { _id: false });
const CmaReportSchema = new Schema({
    token: {
        type: String,
        required: true,
        unique: true,
        default: () => crypto.randomBytes(24).toString('hex'),
    },
    address: {
        fullText: String,
        streetNumber: String,
        streetName: String,
        streetSuffix: String,
        unitNumber: String,
        city: String,
        zip: String,
        state: String,
    },
    details: {
        propertyType: String,
        numBedrooms: Number,
        numBathrooms: Number,
        sqft: Number,
        yearBuilt: Number,
        swimmingPool: String,
    },
    lat: Number,
    long: Number,
    value: { type: Number, required: true },
    low: { type: Number, required: true },
    high: { type: Number, required: true },
    confidence: { type: Number, required: true },
    comparablesUsed: { type: Number, required: true },
    pricePerSqft: Number,
    comparables: [ComparableSchema],
    search: { type: SearchSchema, required: true },
    createdBy: String,
    expiresAt: { type: Date, required: true },
}, {
    timestamps: true,
    collection: 'cma_reports',
    ...defaultSchemaOptions,
});
CmaReportSchema.index({ token: 1 }, { unique: true });
CmaReportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const CmaReportModel = mongoose.models['CmaReport'] ||
    mongoose.model('CmaReport', CmaReportSchema);
export const CMA_REPORT_TTL_DAYS = 90;
//# sourceMappingURL=CmaReport.js.map