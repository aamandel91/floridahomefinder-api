import mongoose, { Schema } from 'mongoose';
import { defaultSchemaOptions } from './schemaOptions.js';
const AnalyticsEventSchema = new Schema({
    type: {
        type: String,
        enum: [
            'pageview',
            'search',
            'propertyView',
            'inquiry',
            'assumable_calculator_viewed',
            'assumable_calculator_calculated',
            'assumable_contact_agent',
        ],
        required: true,
        index: true,
    },
    path: { type: String, default: '/' },
    sessionId: { type: String, index: true },
    metadata: { type: Schema.Types.Mixed },
}, { timestamps: true, ...defaultSchemaOptions });
AnalyticsEventSchema.index({ createdAt: -1 });
AnalyticsEventSchema.index({ type: 1, createdAt: -1 });
export const AnalyticsEventModel = mongoose.models['AnalyticsEvent'] ||
    mongoose.model('AnalyticsEvent', AnalyticsEventSchema);
//# sourceMappingURL=AnalyticsEvent.js.map