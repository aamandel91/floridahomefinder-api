import RepliersBase from './base.js';
import { applyExcludedPropertyStyles, scrubExcludedPropertyStyles, } from '../../config/excludedPropertyStyles.js';
import { rewriteZeroResultRawFilters } from './zeroResultRawFilters.js';
import { RplClass, RplListingClass } from '../../types/repliers.js';
export const rplListingClassToRplClassMapper = {
    [RplListingClass.CondoProperty]: RplClass.condo,
    [RplListingClass.ResidentialProperty]: RplClass.residential,
    [RplListingClass.CommercialProperty]: RplClass.commercial
};
export default class RepliersListings extends RepliersBase {
    async search(params, usePost = false) {
        // Sitewide: never surface Timeshare / Cabana / Co-Ownership inventory.
        const scoped = rewriteZeroResultRawFilters({ ...params });
        applyExcludedPropertyStyles(scoped);
        const { body = {}, map, ...query } = scoped;
        // When using POST, always move `map` into the POST body.
        // Repliers only computes cluster aggregates (aggregates=map) when the
        // polygon is in the request body — sending it as a query param causes
        // the aggregates field to be absent from the response.
        const postBody = usePost && map !== undefined
            ? { ...body, map }
            : body;
        const getQuery = usePost && map !== undefined
            ? query
            : { map, ...query };
        const response = await this.request(usePost ? 'POST' : 'GET', '/listings', getQuery, postBody);
        // `style=not:` does not remove those buckets from details.style aggregates.
        scrubExcludedPropertyStyles(response);
        return response;
    }
    similar(params) {
        const { propertyId, ...otherParams } = params;
        return this.request('GET', `/listings/${propertyId}/similar`, otherParams);
    }
    locations(params) {
        return this.request('GET', `/listings/locations`, params);
    }
    single(params) {
        const { mlsNumber, ...otherParams } = params;
        return this.request('GET', `/listings/${mlsNumber}`, otherParams);
    }
    history(params) {
        return this.request('GET', '/listings/history', params);
    }
    places(params) {
        return this.request('GET', '/places', params);
    }
    // Maybe extract to a separate service?
    nlp(params) {
        return this.request('POST', `/nlp`, {}, {
            ...params
        });
    }
}
//# sourceMappingURL=listings.js.map