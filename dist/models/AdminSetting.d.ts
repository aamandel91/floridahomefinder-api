import mongoose, { Document, Model } from 'mongoose';
export interface IAdminSetting extends Document {
    key: string;
    value: Record<string, unknown>;
    description?: string;
    updatedBy?: string;
    orgId?: mongoose.Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}
export declare const AdminSettingModel: Model<IAdminSetting>;
//# sourceMappingURL=AdminSetting.d.ts.map