import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const SavedSearchSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    name: { type: String, required: true },
    filters: { type: Schema.Types.Mixed, required: true },
    polygons: { type: Schema.Types.Mixed, default: [] },
    mapBounds: { type: Schema.Types.Mixed },
    alertFrequency: { type: String, default: 'daily' },
    lastAlertedAt: { type: Date },
    newCount: { type: Number, default: 0 },
    repliersSearchId: { type: Number },
    source: {
        type: String,
        enum: ['site', 'crm_widget'],
        default: 'site',
    },
    deliveryMode: {
        type: String,
        enum: ['repliers', 'site_batch', 'site_digest'],
        default: 'repliers',
    },
    deliveryStatus: {
        type: String,
        enum: ['active', 'completed', 'paused'],
        default: 'active',
    },
    email: { type: String, index: true },
    suresendPersonId: { type: String },
    repliersClientId: { type: Number },
    notes: { type: String },
    totalMatchCount: { type: Number },
    criteriaKey: { type: String },
    pendingMlsNumbers: { type: [String], default: [] },
    sentMlsNumbers: { type: [String], default: [] },
    lastDigestMlsNumbers: { type: [String], default: [] },
    lastDigestAt: { type: Date },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
SavedSearchSchema.index({ userId: 1 });
SavedSearchSchema.index({
    deliveryMode: 1,
    deliveryStatus: 1,
    lastAlertedAt: 1,
});
SavedSearchSchema.index({ email: 1, source: 1 });
// S-43: same client + same criteria must not create two digests/batches
// (retries / concurrent clicks). Partial so legacy docs without a key stay valid.
SavedSearchSchema.index({ userId: 1, deliveryMode: 1, criteriaKey: 1 }, {
    unique: true,
    partialFilterExpression: { criteriaKey: { $type: 'string' } },
});
export const SavedSearchModel = mongoose.models['SavedSearch'] ||
    mongoose.model('SavedSearch', SavedSearchSchema);
//# sourceMappingURL=SavedSearch.js.map