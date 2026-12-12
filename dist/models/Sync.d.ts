import { Document, Model } from 'mongoose';
export interface ISync extends Document {
    lastProcessedAt?: Date;
    createdAt: Date;
}
export declare const SyncModel: Model<ISync>;
//# sourceMappingURL=Sync.d.ts.map