import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const ClubRevisionSchema = new Schema({
    clubId: { type: Schema.Types.ObjectId, required: true, index: true },
    slug: { type: String, required: true },
    actor: { type: String, required: true },
    source: { type: String, enum: ['mcp', 'admin'], required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
}, {
    ...defaultSchemaOptions,
    timestamps: { createdAt: true, updatedAt: false },
});
ClubRevisionSchema.index({ clubId: 1, createdAt: -1 });
export const ClubRevisionModel = mongoose.models.ClubRevision ||
    mongoose.model('ClubRevision', ClubRevisionSchema);
//# sourceMappingURL=ClubRevision.js.map