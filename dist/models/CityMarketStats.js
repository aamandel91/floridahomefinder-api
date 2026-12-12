import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const TimelineEntrySchema = new Schema({
    date: { type: String, required: true },
    avgSoldPrice: { type: Number, default: 0 },
    medSoldPrice: { type: Number, default: 0 },
    count: { type: Number, default: 0 },
}, { _id: false });
const CityMarketStatsSchema = new Schema({
    city: { type: String, required: true },
    citySlug: { type: String, required: true, unique: true, lowercase: true },
    county: { type: String, required: true },
    avgListPrice: { type: Number, default: 0 },
    medListPrice: { type: Number, default: 0 },
    activeListingCount: { type: Number, default: 0 },
    timeline: { type: [TimelineEntrySchema], default: [] },
    trendDirection: { type: String, enum: ['up', 'down', 'flat'], default: 'flat' },
    trendPercentage: { type: Number, default: 0 },
    avgDaysOnMarket: { type: Number, default: 0 },
    syncedAt: { type: Date },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
CityMarketStatsSchema.index({ citySlug: 1 });
CityMarketStatsSchema.index({ county: 1 });
export const CityMarketStatsModel = mongoose.models['CityMarketStats'] ||
    mongoose.model('CityMarketStats', CityMarketStatsSchema);
//# sourceMappingURL=CityMarketStats.js.map