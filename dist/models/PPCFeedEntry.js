import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const PPCFeedEntrySchema = new Schema({
    key: { type: String, required: true, unique: true, index: true },
    label: { type: String },
    url: { type: String, required: true },
    path: { type: String },
    city: { type: String },
    neighborhood: { type: String },
    subType: { type: String },
    filters: { type: Schema.Types.Mixed, default: {} },
    feedName: { type: String, default: 'default' },
    listingCount: { type: Number },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
PPCFeedEntrySchema.index({ feedName: 1 });
export const PPCFeedEntryModel = mongoose.models['PPCFeedEntry'] ||
    mongoose.model('PPCFeedEntry', PPCFeedEntrySchema);
//# sourceMappingURL=PPCFeedEntry.js.map