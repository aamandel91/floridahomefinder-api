import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const RepliersWebhookSubscriptionSchema = new Schema({
    webhookId: { type: Number, required: true },
    event: { type: String, required: true },
    targetUrl: { type: String, required: true },
    hookSecret: { type: String, default: '' },
    configuration: { type: Schema.Types.Mixed },
    active: { type: Boolean, default: true },
}, { timestamps: true, ...defaultSchemaOptions });
export const RepliersWebhookSubscriptionModel = mongoose.models['RepliersWebhookSubscription'] ||
    mongoose.model('RepliersWebhookSubscription', RepliersWebhookSubscriptionSchema);
const RepliersWebhookEventSchema = new Schema({
    webhookSubscriptionId: {
        type: Schema.Types.ObjectId,
        ref: 'RepliersWebhookSubscription',
        required: true,
    },
    event: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, default: 'received' },
    processedAt: { type: Date },
    error: { type: String },
    createdAt: { type: Date, default: Date.now },
}, { timestamps: false, ...defaultSchemaOptions });
RepliersWebhookEventSchema.index({ status: 1, createdAt: 1 });
export const RepliersWebhookEventModel = mongoose.models['RepliersWebhookEvent'] ||
    mongoose.model('RepliersWebhookEvent', RepliersWebhookEventSchema);
//# sourceMappingURL=RepliersWebhook.js.map