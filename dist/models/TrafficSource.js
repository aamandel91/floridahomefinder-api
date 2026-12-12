import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const TrafficSourceSchema = new Schema({
    clientId: { type: Number, required: true },
    utmSource: { type: String },
    utmMedium: { type: String },
    utmCampaign: { type: String },
    utmTerm: { type: String },
    utmContent: { type: String },
    referer: { type: String },
    landingPage: { type: String },
    trafficType: { type: String },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
TrafficSourceSchema.index({ clientId: 1 });
TrafficSourceSchema.index({ trafficType: 1 });
export const TrafficSourceModel = mongoose.models['TrafficSource'] ||
    mongoose.model('TrafficSource', TrafficSourceSchema);
//# sourceMappingURL=TrafficSource.js.map