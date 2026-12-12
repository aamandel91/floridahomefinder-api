import { Document, Model } from 'mongoose';
export interface ISocial extends Document {
    email: string;
    type: string;
    tokens: Record<string, unknown>;
    createdAt: Date;
    updatedAt: Date;
}
export declare const SocialModel: Model<ISocial>;
//# sourceMappingURL=Social.d.ts.map