import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const MagicLinkSchema = new Schema({
    token: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'SiteUser', required: true },
    purpose: { type: String, required: true, maxlength: 64 },
    destinationPath: { type: String, maxlength: 512 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    invalidatedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
MagicLinkSchema.index({ token: 1 });
MagicLinkSchema.index({ userId: 1 });
export const MagicLinkModel = mongoose.models['MagicLink'] ||
    mongoose.model('MagicLink', MagicLinkSchema);
//# sourceMappingURL=MagicLink.js.map