import mongoose, { Document, Model } from 'mongoose';
export interface ILeadActivity extends Document {
    orgId: mongoose.Types.ObjectId;
    leadId: mongoose.Types.ObjectId;
    activityType: string;
    description?: string;
    performedBy?: string;
    metadata: Record<string, unknown>;
    createdAt: Date;
}
export declare const LeadActivityModel: Model<ILeadActivity>;
//# sourceMappingURL=LeadActivity.d.ts.map