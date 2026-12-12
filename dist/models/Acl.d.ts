import mongoose, { Document, Model } from 'mongoose';
export interface IAcl extends Document {
    email: string;
    role: number;
    orgId?: mongoose.Types.ObjectId;
    createdAt: Date;
}
export declare const AclModel: Model<IAcl>;
//# sourceMappingURL=Acl.d.ts.map