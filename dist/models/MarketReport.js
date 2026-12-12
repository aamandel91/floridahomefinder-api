import crypto from 'node:crypto';
import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
// ─── Schemas ──────────────────────────────────────────────────────────────────
const FiltersSchema = new Schema({
    label: String,
    slug: String,
    city: [String],
    zip: [String],
    area: [String],
    neighborhood: [String],
    locationId: [String],
    style: [String],
    propertyClass: [String],
    minPrice: Number,
    maxPrice: Number,
    minBeds: Number,
    maxBeds: Number,
    minBaths: Number,
    maxBaths: Number,
    minSqft: Number,
    maxSqft: Number,
    minYearBuilt: Number,
    maxYearBuilt: Number,
}, { _id: false });
const MarketReportSchema = new Schema({
    token: {
        type: String,
        required: true,
        unique: true,
        default: () => crypto.randomBytes(24).toString('hex'),
    },
    kind: {
        type: String,
        enum: ['report', 'comparison'],
        required: true,
        default: 'report',
    },
    filters: { type: FiltersSchema },
    filtersA: { type: FiltersSchema },
    filtersB: { type: FiltersSchema },
    result: { type: Schema.Types.Mixed, required: true },
    createdBy: String,
    expiresAt: { type: Date, required: true },
}, {
    timestamps: true,
    collection: 'market_reports',
    ...defaultSchemaOptions,
});
MarketReportSchema.index({ token: 1 }, { unique: true });
MarketReportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const MarketReportModel = mongoose.models['MarketReport'] ||
    mongoose.model('MarketReport', MarketReportSchema);
export const MARKET_REPORT_TTL_DAYS = 180;
//# sourceMappingURL=MarketReport.js.map