import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const LeadTagStateSchema = new Schema({
    email: { type: String, required: true, lowercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser' },
    tag: { type: String, required: true },
    appliedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, default: null },
    lastTriggerAt: { type: Date, required: true, default: Date.now },
    metadata: { type: Schema.Types.Mixed },
}, {
    timestamps: true,
    collection: 'lead_tag_states',
    ...defaultSchemaOptions,
});
LeadTagStateSchema.index({ email: 1, tag: 1 }, { unique: true });
// The sweep queries expiresAt; this TTL index doubles as the safety net,
// purging a week after expiry (the sweep removes from SureSend first).
LeadTagStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60, sparse: true });
export const LeadTagStateModel = mongoose.models['LeadTagState'] ||
    mongoose.model('LeadTagState', LeadTagStateSchema);
//# sourceMappingURL=LeadTagState.js.map