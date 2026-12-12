import _debug from 'debug';
import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { favoritesCreateSchema } from '../../../validate/favorites.js';
const debug = _debug('repliers:services:selectSavePropertyParams');
export default class SelectSavePropertyParams extends BaseEventCollectionSelector {
    select = async (ctx) => {
        const { error, value } = favoritesCreateSchema.validate({
            ...ctx.request.body,
            clientId: ctx.state['user']?.sub
        });
        if (error) {
            debug('[selectSavePropertyParams] error %O', error);
            return null;
        }
        const { mlsNumber, boardId } = value;
        const pageUrl = this.buildPropertyUrl(mlsNumber, boardId);
        const defaults = await this.getDefaults(ctx);
        return {
            ...defaults,
            type: 'Saved Property',
            pageUrl,
            pageReferrer: defaults.pageReferrer || pageUrl,
            property: await this.getProperty(mlsNumber, boardId)
        };
    };
}
//# sourceMappingURL=selectSavePropertyParams.js.map