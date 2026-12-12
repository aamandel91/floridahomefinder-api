import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { RplClientsClient } from '../../../services/repliers/clients.js';
import { BossEventsCreateRequest, CustomPeopleFields } from '../../../services/boss.js';
export default class SelectClientRegistrationParams extends BaseEventCollectionSelector {
    select: ({ user, provider, referer, trafficSource }: {
        user: RplClientsClient;
        provider: string;
        referer?: string;
        trafficSource?: {
            utmSource?: string;
            utmMedium?: string;
            utmCampaign?: string;
            trafficType?: string;
            landingPage?: string;
        };
    }) => Promise<BossEventsCreateRequest | null>;
    envSpecificPersonFields(user: RplClientsClient, provider: string, trafficSource?: {
        utmSource?: string;
        utmMedium?: string;
        utmCampaign?: string;
        trafficType?: string;
    }): CustomPeopleFields;
}
//# sourceMappingURL=selectClientRegistrationParams.d.ts.map