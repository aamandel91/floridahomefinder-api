import mongoose, { Document, Model } from 'mongoose';
export interface IAgent extends Document {
    orgId: mongoose.Types.ObjectId;
    userId?: string;
    email: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phone?: string;
    licenseNumber?: string;
    bio?: string;
    profileImageCloudinaryId?: string;
    subdomain?: string;
    agentId?: string;
    yearsExperience?: number;
    specialties: string[];
    languages: string[];
    socialLinks: Record<string, unknown>;
    active: boolean;
    featured: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
}
export declare const AgentModel: Model<IAgent>;
//# sourceMappingURL=Agent.d.ts.map