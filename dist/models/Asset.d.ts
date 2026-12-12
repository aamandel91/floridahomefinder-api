import mongoose, { Document, Model } from 'mongoose';
export interface IAsset extends Document {
    assetId: string;
    email: string;
    type: string;
    data: Record<string, unknown>;
    orgId?: mongoose.Types.ObjectId;
    createdAt: Date;
}
export declare const AssetModel: Model<IAsset>;
//# sourceMappingURL=Asset.d.ts.map