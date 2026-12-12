import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const OrganizationSchema = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    plan: {
        type: String,
        enum: ['trial', 'starter', 'professional', 'enterprise'],
        default: 'trial',
    },
    status: {
        type: String,
        enum: ['active', 'suspended', 'cancelled'],
        default: 'active',
    },
    settings: { type: Schema.Types.Mixed, default: {} },
    stripeCustomerId: { type: String },
    stripeSubscriptionId: { type: String },
    trialEndsAt: { type: Date },
    primaryDomain: { type: String },
    customDomain: { type: String },
    logoCloudinaryId: { type: String },
    primaryColor: { type: String, default: '#1976d2' },
    secondaryColor: { type: String, default: '#dc004e' },
    contactEmail: { type: String, lowercase: true },
    contactPhone: { type: String },
}, {
    timestamps: true,
    ...defaultSchemaOptions,
});
export const OrganizationModel = mongoose.models['Organization'] ||
    mongoose.model('Organization', OrganizationSchema);
//# sourceMappingURL=Organization.js.map