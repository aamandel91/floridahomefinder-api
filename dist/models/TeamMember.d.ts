import { Document, Model } from 'mongoose';
export type TeamTenantScope = 'countryclub' | 'floridahomefinder' | 'both';
export interface ITeamMember extends Document {
    tenantScope: TeamTenantScope;
    slug: string;
    fullName: string;
    title: string;
    licenseNumber: string;
    headshotUrl: string | null;
    bio: string | null;
    phoneE164: string | null;
    email: string | null;
    languages: string[];
    serviceAreaCitySlugs: string[];
    clubSlugs: string[];
    socialLinks: Record<string, string>;
    repliersAgentIds: string[];
    sortOrder: number;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
}
export declare const TeamMemberModel: Model<ITeamMember>;
//# sourceMappingURL=TeamMember.d.ts.map