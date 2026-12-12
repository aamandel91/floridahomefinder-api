import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const WebhookSchema = new Schema({
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
}, {
    timestamps: false,
    ...defaultSchemaOptions,
});
export const WebhookModel = mongoose.models['Webhook'] || mongoose.model('Webhook', WebhookSchema);
//# sourceMappingURL=Webhook.js.map