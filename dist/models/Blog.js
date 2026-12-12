import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const BlogSchema = new Schema({
    slug: { type: String, required: true, unique: true, lowercase: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    content: { type: String, required: true },
    featuredImageUrl: { type: String },
    featuredImageCloudinaryId: { type: String },
    authorEmail: { type: String, required: true, lowercase: true },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    tags: { type: [String], default: [] },
    categories: { type: [String], default: [] },
    metaTitle: { type: String },
    metaDescription: { type: String },
    metaKeywords: { type: [String], default: [] },
    aiSuggestedMeta: { type: Boolean, default: false },
    aiSuggestedTags: { type: Boolean, default: false },
    suggestedTags: { type: Schema.Types.Mixed },
    rejectedTags: { type: [String], default: [] },
    autoTaggedAt: { type: Date },
    publishedAt: { type: Date },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
BlogSchema.index({ status: 1, publishedAt: -1 });
BlogSchema.index({ authorEmail: 1 });
BlogSchema.index({ orgId: 1 });
export const BlogModel = mongoose.models['Blog'] || mongoose.model('Blog', BlogSchema);
//# sourceMappingURL=Blog.js.map