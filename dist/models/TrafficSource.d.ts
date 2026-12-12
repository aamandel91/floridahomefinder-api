import { Document, Model } from 'mongoose';
export interface ITrafficSource extends Document {
    clientId: number;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
    referer?: string;
    landingPage?: string;
    trafficType?: string;
    createdAt: Date;
}
export declare const TrafficSourceModel: Model<ITrafficSource>;
//# sourceMappingURL=TrafficSource.d.ts.map