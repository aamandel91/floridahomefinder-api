import mongoose, { Document, Model } from 'mongoose';
export interface IInvitation extends Document {
    orgId: mongoose.Types.ObjectId;
    email: string;
    role: string;
    token: string;
    invitedBy?: string;
    expiresAt?: Date;
    acceptedAt?: Date;
    createdAt: Date;
}
export declare const InvitationModel: Model<IInvitation>;
//# sourceMappingURL=Invitation.d.ts.map