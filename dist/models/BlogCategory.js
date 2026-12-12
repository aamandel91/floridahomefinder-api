import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const BlogCategorySchema = new Schema({
    name: { type: String, required: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },
    usageCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
BlogCategorySchema.index({ slug: 1 });
export const BlogCategoryModel = mongoose.models['BlogCategory'] ||
    mongoose.model('BlogCategory', BlogCategorySchema);
//# sourceMappingURL=BlogCategory.js.map