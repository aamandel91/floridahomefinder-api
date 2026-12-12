import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const AssetSchema = new Schema({
    assetId: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    type: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
AssetSchema.index({ assetId: 1, email: 1, type: 1 }, { unique: true });
AssetSchema.index({ email: 1 });
AssetSchema.index({ orgId: 1 });
export const AssetModel = mongoose.models['Asset'] || mongoose.model('Asset', AssetSchema);
//# sourceMappingURL=Asset.js.map