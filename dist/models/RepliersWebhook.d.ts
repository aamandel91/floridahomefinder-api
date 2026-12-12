import mongoose, { Document, Model } from 'mongoose';
export interface IRepliersWebhookSubscription extends Document {
    webhookId: number;
    event: string;
    targetUrl: string;
    hookSecret: string;
    configuration?: Record<string, unknown>;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
}
export declare const RepliersWebhookSubscriptionModel: Model<IRepliersWebhookSubscription>;
export interface IRepliersWebhookEvent extends Document {
    webhookSubscriptionId: mongoose.Types.ObjectId;
    event: string;
    payload: Record<string, unknown>;
    status: 'received' | 'processing' | 'processed' | 'failed' | 'skipped';
    processedAt?: Date;
    error?: string;
    createdAt: Date;
}
export declare const RepliersWebhookEventModel: Model<IRepliersWebhookEvent>;
//# sourceMappingURL=RepliersWebhook.d.ts.map