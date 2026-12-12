import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const LeadActivitySchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    activityType: { type: String, required: true },
    description: { type: String },
    performedBy: { type: String },
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
LeadActivitySchema.index({ leadId: 1, createdAt: -1 });
LeadActivitySchema.index({ orgId: 1 });
export const LeadActivityModel = mongoose.models['LeadActivity'] ||
    mongoose.model('LeadActivity', LeadActivitySchema);
//# sourceMappingURL=LeadActivity.js.map