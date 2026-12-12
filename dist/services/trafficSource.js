import _debug from 'debug';
import { TrafficSourceModel } from '../models/TrafficSource.js';
const debug = _debug('repliers:services:trafficSource');
export default class TrafficSourceService {
    logger;
    config;
    constructor(logger, config) {
        this.logger = logger;
        this.config = config;
    }
    determineTrafficType(utmSource, utmMedium) {
        if (!utmSource && !utmMedium) {
            return 'direct';
        }
        const source = (utmSource || '').toLowerCase();
        const medium = (utmMedium || '').toLowerCase();
        const paidMediums = ['cpc', 'ppc', 'paid', 'paidsearch', 'cpm', 'banner'];
        const paidSources = [
            'google',
            'bing',
            'facebook',
            'linkedin',
            'twitter',
            'instagram',
        ];
        if (paidMediums.includes(medium)) {
            return 'ppc';
        }
        if (paidSources.includes(source) && medium.includes('ad')) {
            return 'ppc';
        }
        if (medium === 'organic' || source === 'google' || source === 'bing') {
            return 'organic';
        }
        if (medium === 'referral') {
            return 'referral';
        }
        if (['social', 'facebook', 'twitter', 'linkedin', 'instagram'].includes(source)) {
            return 'social';
        }
        if (medium === 'email') {
            return 'email';
        }
        return 'other';
    }
    async storeTrafficSource(data) {
        try {
            if (this.config.app.disable_persistence) {
                debug('Persistence disabled, skipping traffic source storage');
                return null;
            }
            const trafficType = this.determineTrafficType(data.utmSource, data.utmMedium);
            const record = await TrafficSourceModel.create({
                clientId: data.clientId,
                utmSource: data.utmSource,
                utmMedium: data.utmMedium,
                utmCampaign: data.utmCampaign,
                utmTerm: data.utmTerm,
                utmContent: data.utmContent,
                trafficType,
                referer: data.referer,
                landingPage: data.landingPage,
            });
            return this.mapRecord(record);
        }
        catch (err) {
            this.logger.error({ err, data }, 'Failed to store traffic source');
            debug('Error storing traffic source: %O', err);
            return null;
        }
    }
    async getTrafficSource(clientId) {
        try {
            if (this.config.app.disable_persistence) {
                return null;
            }
            const record = await TrafficSourceModel.findOne({ clientId })
                .sort({ createdAt: -1 })
                .lean();
            return record ? this.mapRecord(record) : null;
        }
        catch (err) {
            this.logger.error({ err, clientId }, 'Failed to get traffic source');
            return null;
        }
    }
    async getClientsByTrafficType(trafficType) {
        try {
            if (this.config.app.disable_persistence) {
                return [];
            }
            const records = await TrafficSourceModel.distinct('clientId', {
                trafficType,
            });
            return records;
        }
        catch (err) {
            this.logger.error({ err, trafficType }, 'Failed to get clients by traffic type');
            return [];
        }
    }
    async isPpcTraffic(clientId) {
        const trafficSource = await this.getTrafficSource(clientId);
        return trafficSource?.trafficType === 'ppc';
    }
    mapRecord(record) {
        return {
            id: String(record._id),
            clientId: record.clientId,
            utmSource: record.utmSource,
            utmMedium: record.utmMedium,
            utmCampaign: record.utmCampaign,
            utmTerm: record.utmTerm,
            utmContent: record.utmContent,
            trafficType: record.trafficType || 'other',
            referer: record.referer,
            landingPage: record.landingPage,
            createdAt: record.createdAt || new Date(),
        };
    }
}
//# sourceMappingURL=trafficSource.js.map