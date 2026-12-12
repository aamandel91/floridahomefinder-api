import mongoose, { Document, Model } from 'mongoose';
export interface IMagicLink extends Document {
    token: string;
    userId: mongoose.Types.ObjectId;
    purpose: string;
    destinationPath?: string;
    expiresAt: Date;
    usedAt?: Date;
    invalidatedAt?: Date;
    createdAt: Date;
}
export declare const MagicLinkModel: Model<IMagicLink>;
//# sourceMappingURL=MagicLink.d.ts.map