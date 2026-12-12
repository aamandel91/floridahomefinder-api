import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const LeadViewEventSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    mlsNumber: { type: String, required: true },
    zip: { type: String },
    forRent: { type: Boolean, default: false },
    label: { type: String },
    day: { type: String, required: true },
    viewedAt: { type: Date, required: true, default: Date.now },
}, {
    timestamps: true,
    collection: 'lead_view_events',
    ...defaultSchemaOptions,
});
LeadViewEventSchema.index({ userId: 1, viewedAt: -1 });
LeadViewEventSchema.index({ userId: 1, mlsNumber: 1, viewedAt: -1 });
LeadViewEventSchema.index({ userId: 1, zip: 1, viewedAt: -1 });
LeadViewEventSchema.index({ userId: 1, mlsNumber: 1, day: 1 });
LeadViewEventSchema.index({ viewedAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });
export const LeadViewEventModel = mongoose.models['LeadViewEvent'] ||
    mongoose.model('LeadViewEvent', LeadViewEventSchema);
//# sourceMappingURL=LeadViewEvent.js.map