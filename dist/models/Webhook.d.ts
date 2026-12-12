import { Document, Model } from 'mongoose';
export interface IWebhook extends Document {
    type: string;
    payload: Record<string, unknown>;
    status: string;
    createdAt: Date;
}
export declare const WebhookModel: Model<IWebhook>;
//# sourceMappingURL=Webhook.d.ts.map