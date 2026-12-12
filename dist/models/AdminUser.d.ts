import { Document, Model } from 'mongoose';
export interface IAdminUser extends Document {
    email: string;
    passwordHash: string;
    firstName?: string;
    lastName?: string;
    role: string;
    createdAt: Date;
    updatedAt: Date;
}
export declare const AdminUserModel: Model<IAdminUser>;
//# sourceMappingURL=AdminUser.d.ts.map