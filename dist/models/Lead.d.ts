import mongoose, { Document, Model } from 'mongoose';
export interface ILead extends Document {
    orgId: mongoose.Types.ObjectId;
    firstName?: string;
    lastName?: string;
    email: string;
    phone?: string;
    source?: string;
    status: string;
    assignedTo?: string;
    propertyInterest?: string;
    tags: string[];
    customFields: Record<string, unknown>;
    notes?: string;
    lastContactAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const LeadModel: Model<ILead>;
//# sourceMappingURL=Lead.d.ts.map