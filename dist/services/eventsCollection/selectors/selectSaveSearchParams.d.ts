import BaseEventCollectionSelector, { EventsCollectionPropertiesSelector } from './baseEventCollectionSelector.js';
import { RplSaveSearch } from '../../../services/repliers/searches.js';
export default class SelectSaveSearchParams extends BaseEventCollectionSelector {
    select: EventsCollectionPropertiesSelector;
    isSearchModel(body: unknown): body is RplSaveSearch;
    getSaveSearchUrl(responseBody: unknown): string;
}
//# sourceMappingURL=selectSaveSearchParams.d.ts.map