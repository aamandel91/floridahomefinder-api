import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const SiteUserSchema = new Schema({
    email: { type: String, required: true, unique: true, lowercase: true },
    name: { type: String },
    phone: { type: String },
    contactPreference: { type: String, enum: ['call', 'text'] },
    authProvider: { type: String },
    passwordHash: { type: String },
    passwordChangedAt: { type: Date },
    passwordResetTokenHash: { type: String },
    passwordResetExpires: { type: Date },
    favorites: { type: [Schema.Types.Mixed], default: [] },
    searchHistory: { type: [Schema.Types.Mixed], default: [] },
    repliersClientId: { type: Number },
    lastReturnVisitAt: { type: Date },
    lastActivityAt: { type: Date },
}, {
    timestamps: true,
    collection: 'site_users',
    ...defaultSchemaOptions,
});
SiteUserSchema.index({ repliersClientId: 1 });
export const SiteUserModel = mongoose.models['SiteUser'] || mongoose.model('SiteUser', SiteUserSchema);
//# sourceMappingURL=SiteUser.js.map