import { Document, Model } from 'mongoose';
export type AnalyticsEventType = 'pageview' | 'search' | 'propertyView' | 'inquiry' | 'assumable_calculator_viewed' | 'assumable_calculator_calculated' | 'assumable_contact_agent';
export interface IAnalyticsEvent extends Document {
    type: AnalyticsEventType;
    path: string;
    sessionId?: string;
    metadata?: Record<string, unknown>;
    createdAt: Date;
    updatedAt: Date;
}
export declare const AnalyticsEventModel: Model<IAnalyticsEvent>;
//# sourceMappingURL=AnalyticsEvent.d.ts.map