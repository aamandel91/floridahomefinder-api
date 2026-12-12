import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
export interface TrafficSourceData {
    clientId: number;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
    trafficType: string;
    referer?: string;
    landingPage?: string;
}
export interface TrafficSourceRecord extends TrafficSourceData {
    id: string;
    createdAt: Date;
}
export default class TrafficSourceService {
    private logger;
    private config;
    constructor(logger: Logger, config: AppConfig);
    private determineTrafficType;
    storeTrafficSource(data: Omit<TrafficSourceData, 'trafficType'>): Promise<TrafficSourceRecord | null>;
    getTrafficSource(clientId: number): Promise<TrafficSourceRecord | null>;
    getClientsByTrafficType(trafficType: string): Promise<number[]>;
    isPpcTraffic(clientId: number): Promise<boolean>;
    private mapRecord;
}
//# sourceMappingURL=trafficSource.d.ts.map