import _debug from 'debug';
import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { searchesCreateSchema } from '../../../validate/searches.js';
const debug = _debug('repliers:services:selectSaveSearchParams');
export default class SelectSaveSearchParams extends BaseEventCollectionSelector {
    select = async (ctx) => {
        const { error, value } = searchesCreateSchema.validate({
            ...ctx.request.body,
            clientId: ctx.state['user'].sub
        });
        if (error) {
            debug('[selectSaveSearchParams] error %O', error);
            return null;
        }
        const defaults = await this.getDefaults(ctx);
        const searchUrl = this.getSaveSearchUrl(ctx.body);
        return {
            ...defaults,
            type: 'Saved Property Search',
            pageUrl: defaults.pageReferrer,
            propertySearch: this.mapRplPropertySearchToBoss(value),
            description: searchUrl ? `Saved search url: ${searchUrl}` : undefined
        };
    };
    isSearchModel(body) {
        return typeof body === 'object' && body !== null && 'searchId' in body;
    }
    getSaveSearchUrl(responseBody) {
        if (this.isSearchModel(responseBody) &&
            this.config.eventsCollection.savedSearchUrl) {
            return this.config.eventsCollection.savedSearchUrl.replace('[SEARCH_ID]', responseBody.searchId.toString());
        }
        return null;
    }
}
//# sourceMappingURL=selectSaveSearchParams.js.map