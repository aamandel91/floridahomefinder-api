import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const SocialSchema = new Schema({
    email: { type: String, required: true, lowercase: true },
    type: { type: String, required: true },
    tokens: { type: Schema.Types.Mixed, default: {} },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
SocialSchema.index({ email: 1, type: 1 }, { unique: true });
export const SocialModel = mongoose.models['Social'] || mongoose.model('Social', SocialSchema);
//# sourceMappingURL=Social.js.map