import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const ContentPageSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    title: { type: String, required: true },
    slug: { type: String, required: true, lowercase: true },
    content: {
        type: Schema.Types.Mixed,
        default: { modules: [], sidebar: [] },
    },
    status: { type: String, default: 'draft' },
    featuredImageUrl: { type: String },
    featuredImageCloudinaryId: { type: String },
    isTemplate: { type: Boolean, default: false },
    templateName: { type: String },
    parentPageId: { type: Schema.Types.ObjectId, ref: 'ContentPage' },
    category: { type: String },
    metaTitle: { type: String },
    metaDescription: { type: String },
    metaKeywords: { type: [String], default: [] },
    robots: { type: String, default: 'index,follow' },
    customCss: { type: String },
    customJs: { type: String },
    publishedAt: { type: Date },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
ContentPageSchema.index({ orgId: 1, slug: 1 }, { unique: true });
ContentPageSchema.index({ orgId: 1, status: 1 });
export const ContentPageModel = mongoose.models['ContentPage'] ||
    mongoose.model('ContentPage', ContentPageSchema);
//# sourceMappingURL=ContentPage.js.map