import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const AclSchema = new Schema({
    email: { type: String, required: true, unique: true, lowercase: true },
    role: { type: Number, required: true },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
AclSchema.index({ orgId: 1 });
export const AclModel = mongoose.models['Acl'] || mongoose.model('Acl', AclSchema);
//# sourceMappingURL=Acl.js.map