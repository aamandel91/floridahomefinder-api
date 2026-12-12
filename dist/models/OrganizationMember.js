import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const OrganizationMemberSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true },
    role: { type: String, required: true },
    invitedBy: { type: String },
    invitedAt: { type: Date },
    joinedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
OrganizationMemberSchema.index({ orgId: 1, email: 1 }, { unique: true });
OrganizationMemberSchema.index({ orgId: 1 });
OrganizationMemberSchema.index({ email: 1 });
export const OrganizationMemberModel = mongoose.models['OrganizationMember'] ||
    mongoose.model('OrganizationMember', OrganizationMemberSchema);
//# sourceMappingURL=OrganizationMember.js.map