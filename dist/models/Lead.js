import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const LeadSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    firstName: { type: String },
    lastName: { type: String },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String },
    source: { type: String },
    status: { type: String, default: 'new' },
    assignedTo: { type: String, lowercase: true },
    propertyInterest: { type: String },
    tags: { type: [String], default: [] },
    customFields: { type: Schema.Types.Mixed, default: {} },
    notes: { type: String },
    lastContactAt: { type: Date },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
LeadSchema.index({ orgId: 1, status: 1 });
LeadSchema.index({ assignedTo: 1 });
LeadSchema.index({ createdAt: -1 });
export const LeadModel = mongoose.models['Lead'] || mongoose.model('Lead', LeadSchema);
//# sourceMappingURL=Lead.js.map