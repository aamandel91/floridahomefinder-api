import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
export default class SelectViewPropertyParams extends BaseEventCollectionSelector {
    select = async (ctx) => {
        const defaults = await this.getDefaults(ctx);
        const property = ctx.body;
        const pageUrl = this.buildPropertyUrl(property?.mlsNumber, property?.boardId);
        // POLSINELLO asked to report only Viewed Property, but experimentally removing Visited Open House for all clients
        // const hasOpenHouse = !!property.openHouse && !!Object.values(property.openHouse).find(openHouse => openHouse["date"]); // perhaps a helper function? not sure about location
        return {
            ...defaults,
            type: 'Viewed Property',
            pageUrl,
            property: this.mapRplPropertyToBoss(property),
            pageReferrer: defaults.pageReferrer || pageUrl
        };
    };
}
//# sourceMappingURL=selectViewPropertyParams.js.map