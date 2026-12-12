import mongoose, { Document, Model } from 'mongoose';
export interface IOrganizationMember extends Document {
    orgId: mongoose.Types.ObjectId;
    email: string;
    role: string;
    invitedBy?: string;
    invitedAt?: Date;
    joinedAt?: Date;
    createdAt: Date;
}
export declare const OrganizationMemberModel: Model<IOrganizationMember>;
//# sourceMappingURL=OrganizationMember.d.ts.map