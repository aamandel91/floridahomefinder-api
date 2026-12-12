import { Document, Model } from 'mongoose';
export type OrganizationPlan = 'trial' | 'starter' | 'professional' | 'enterprise';
export type OrganizationStatus = 'active' | 'suspended' | 'cancelled';
export interface IOrganization extends Document {
    name: string;
    slug: string;
    plan: OrganizationPlan;
    status: OrganizationStatus;
    settings: Record<string, unknown>;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    trialEndsAt?: Date;
    primaryDomain?: string;
    customDomain?: string;
    logoCloudinaryId?: string;
    primaryColor: string;
    secondaryColor: string;
    contactEmail?: string;
    contactPhone?: string;
    createdAt: Date;
    updatedAt: Date;
}
export declare const OrganizationModel: Model<IOrganization>;
//# sourceMappingURL=Organization.d.ts.map