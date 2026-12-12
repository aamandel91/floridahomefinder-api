import BaseEventCollectionSelector, { EventsCollectionPropertiesSelector } from './baseEventCollectionSelector.js';
type Context = any;
import { CustomPeopleFields } from 'services/boss.js';
export default class SelectAgentClientRegistrationParams extends BaseEventCollectionSelector {
    select: EventsCollectionPropertiesSelector;
    envSpecificPersonFields(ctx: Context): CustomPeopleFields;
}
export {};
//# sourceMappingURL=selectAgentClientRegistrationParams.d.ts.map