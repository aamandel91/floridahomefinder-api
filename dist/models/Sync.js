import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const SyncSchema = new Schema({
    lastProcessedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
export const SyncModel = mongoose.models['Sync'] || mongoose.model('Sync', SyncSchema);
//# sourceMappingURL=Sync.js.map