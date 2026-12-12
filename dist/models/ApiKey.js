import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
export const API_KEY_SCOPES = ['read', 'write'];
const ApiKeySchema = new Schema({
    name: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    prefix: { type: String, required: true },
    scopes: { type: [String], enum: API_KEY_SCOPES, default: ['read', 'write'] },
    createdBy: { type: String },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date, default: null },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
export const ApiKeyModel = mongoose.models['ApiKey'] || mongoose.model('ApiKey', ApiKeySchema);
//# sourceMappingURL=ApiKey.js.map