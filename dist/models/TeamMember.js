import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const TeamMemberSchema = new Schema({
    tenantScope: {
        type: String,
        enum: ['countryclub', 'floridahomefinder', 'both'],
        required: true,
        default: 'both',
    },
    slug: { type: String, required: true, lowercase: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    title: { type: String, default: '' },
    licenseNumber: { type: String, default: '' },
    headshotUrl: { type: String, default: null },
    bio: { type: String, default: null },
    phoneE164: { type: String, default: null },
    email: { type: String, default: null, lowercase: true },
    languages: { type: [String], default: [] },
    serviceAreaCitySlugs: { type: [String], default: [] },
    clubSlugs: { type: [String], default: [] },
    socialLinks: { type: Schema.Types.Mixed, default: {} },
    repliersAgentIds: { type: [String], default: [] },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
TeamMemberSchema.index({ slug: 1 }, { unique: true });
TeamMemberSchema.index({ active: 1, tenantScope: 1, sortOrder: 1 });
export const TeamMemberModel = mongoose.models['TeamMember'] ||
    mongoose.model('TeamMember', TeamMemberSchema);
//# sourceMappingURL=TeamMember.js.map