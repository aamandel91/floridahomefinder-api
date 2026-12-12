import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const InvitationSchema = new Schema({
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    email: { type: String, required: true, lowercase: true },
    role: { type: String, required: true },
    token: { type: String, required: true, unique: true },
    invitedBy: { type: String },
    expiresAt: { type: Date },
    acceptedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
InvitationSchema.index({ orgId: 1 });
InvitationSchema.index({ token: 1 });
export const InvitationModel = mongoose.models['Invitation'] ||
    mongoose.model('Invitation', InvitationSchema);
//# sourceMappingURL=Invitation.js.map