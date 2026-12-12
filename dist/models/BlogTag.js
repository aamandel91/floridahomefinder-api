import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const BlogTagSchema = new Schema({
    name: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    usageCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
BlogTagSchema.index({ slug: 1 });
export const BlogTagModel = mongoose.models['BlogTag'] || mongoose.model('BlogTag', BlogTagSchema);
//# sourceMappingURL=BlogTag.js.map