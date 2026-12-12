import { RplStatus, RplYesNo } from '../../types/repliers.js';
import BaseScrubber from './base.js';
import { scrubListingRaw } from './mlsExtras.js';
import { isRegisteredForSold, isSoldListing, } from './soldGate.js';
import { applySellerFlagsToListing, filterIdxWithheldListings, } from './sellerFlags.js';
import _debug from 'debug';
import _ from 'lodash';
const debug = _debug('repliers:scrubber:listings');
const DropFields = ['agents', 'raw'];
import config from '../../config.js';
const SafeFields = [
    'address',
    'class',
    'map',
    'propertyType',
    'type',
    'mlsNumber',
    'permissions',
    'status',
    'boardId',
    'listDate',
    'images',
    'imagesScore',
    'listPrice',
    'details',
    'openHouse',
    'imageInsights',
    // Fields required for the Comparables table and Price History on sold listings.
    // comparables is the array itself; soldPrice/soldDate/lastStatus survive the
    // per-comp and per-history-item scrub so both sections display meaningful data.
    // history was removed from DropFields to allow per-item scrubbing to run.
    // Sold fields are public (gate removed Sep 2026).
    'comparables',
    'soldPrice',
    'soldDate',
    'lastStatus',
    'history',
    // Listing agent attribution — required for IDX compliance on all listings.
    'agents',
    'standardStatus',
    'office',
];
// When displayAddressOnInternet === N, only non-street geo may remain.
// Street name/suffix/direction and majorIntersection reveal the street and
// must be scrubbed — ZIP is allowed (entity falls back to "{City}, FL {zip}").
const SafeAddressFields = [
    'area',
    'city',
    'district',
    'neighborhood',
    'state',
    'zip',
    'communityCode',
    'country'
];
export class ListingsScrubber extends BaseScrubber {
    args;
    constructor(args) {
        debug('Function call args: %O', args);
        super();
        this.args = args;
    }
    registered() {
        const appState = this.args?.[0]?.app_state;
        return isRegisteredForSold(appState?.user);
    }
    asGuest(data) {
        debug('Scrubbing as guest');
        debug('Data: %s, Dups: %O', data['mlsNumber'], data['duplicates']);
        if (config.settings.scrubbing_duplicates_enabled &&
            data['status'] === RplStatus.A &&
            // for all which have status = A AND
            (!Array.isArray(data['duplicates']) ||
                !data['duplicates'].includes(config.settings.scrubbing_ref_board_id)) // ( if no duplicates or duplicates is array which doesn't have CREA_BOARD_RESOURCE_ID number )
        ) {
            data['permissions'].displayPublic = RplYesNo.N; // treat as disaplyPublic = N
        }
        // Sold listings (any brokerage) are public — keep cards/PDPs intact.
        // Honour MLS address-display permission only. Do not run the status=U
        // soft-scrub path, which would strip street address from Closed rows.
        if (isSoldListing(data)) {
            if (data['permissions']?.displayAddressOnInternet === RplYesNo.N) {
                data['address'] = this.objectScrubber(data['address'], SafeAddressFields);
            }
            if ('history' in data && data.history) {
                data.history = data.history.map((item) => this.scrubHistoryItem(item));
            }
            return data;
        }
        if (data['status'] === RplStatus.U ||
            data['permissions'].displayPublic === RplYesNo.N) {
            if ('address' in data) {
                data['address'] = this.objectScrubber(data['address'], SafeAddressFields);
            }
            data = this.objectScrubber(data, SafeFields);
            data = this.dropFields(data, DropFields);
        }
        if ('history' in data && data.history) {
            data.history = data.history.map((item) => this.scrubHistoryItem(item));
        }
        return data;
    }
    scrubHistoryItem(item) {
        const copy = { ...item };
        if ('address' in copy && copy.address) {
            copy.address = this.objectScrubber(copy.address, SafeAddressFields);
        }
        let result = this.objectScrubber(copy, SafeFields);
        result = this.dropFields(result, DropFields);
        return result;
    }
    asUser(data) {
        debug('Scrubbing as user');
        return data;
    }
    asAnyone(data) {
        debug('Scrubbing everything else');
        if ('comparables' in data && data.comparables) {
            debug('Have comparables');
            data.comparables = data.comparables.map((item) => {
                const extendedItem = this.extend(item, ['permissions', 'boardId'], data);
                extendedItem.status = this.mapLastStatus(item);
                debug('%o', extendedItem);
                return this.scrub(extendedItem);
            });
        }
        if (data['permissions']?.displayAddressOnInternet === RplYesNo.N) {
            data['address'] = this.objectScrubber(data['address'], SafeAddressFields);
        }
        return data;
    }
    extend(data, fields, source) {
        const copy = JSON.parse(JSON.stringify(data)); // Make full copy not reference
        const result = {};
        for (const field of fields) {
            result[field] = source[field];
        }
        return {
            ...copy,
            ...result
        };
    }
    mapLastStatus(item) {
        const { status, lastStatus } = item;
        if (status === RplStatus.A ||
            (lastStatus !== undefined &&
                ['New', 'Sc', 'Sce', 'Lc', 'Pc', 'Ext', 'Lce', 'Dft'].includes(lastStatus))) {
            return RplStatus.A;
        }
        return RplStatus.U;
    }
    scrub(data) {
        const clone = _.cloneDeep(data);
        // Item 45 — sync RESO seller flags → permissions / strip AVM before raw drops.
        applySellerFlagsToListing(clone);
        // force permission value - mainly for Demo purposes
        if (config.settings.scrubbing_force_display_public_yes) {
            clone.permissions.displayPublic = RplYesNo.Y;
        }
        const registered = this.registered();
        // don't scrub (legacy CREA-style) if boardId is missing in settings list of boards
        if (!config.settings.scrubbing_board_ids.includes(clone.boardId)) {
            // Still strip MLS-private raw fields — board opt-out must not leak OwnerName /
            // PrivateRemarks / ListAgent* to the browser (Master §0D M1).
            return scrubListingRaw(clone);
        }
        let result;
        if (!registered) {
            result = this.asGuest(clone);
        }
        else {
            result = this.asUser(clone);
        }
        // Always convert raw → mlsExtras after guest/user scrubbing so map pop-ups
        // and PDPs never download private MLS keys over the wire.
        return scrubListingRaw(this.asAnyone(result));
    }
}
export const scrubbed = (key) => {
    return (_target, memberName, propertyDescriptor) => {
        return {
            get() {
                // function may accept params with state or w/o state property
                const wrapperFn = (...args) => {
                    return propertyDescriptor.value
                        .apply(this, args)
                        .then((result) => {
                        let scrubbingArray = key ? result[key] : [result]; // single or array
                        const scrubber = new ListingsScrubber(args);
                        scrubbingArray = scrubbingArray || [];
                        let scrubbedData = scrubbingArray.map(scrubber.scrub.bind(scrubber));
                        // Search / similar arrays: IDX withhold only (sold gate removed).
                        if (key && (key === 'listings' || key === 'similar')) {
                            scrubbedData = filterIdxWithheldListings(scrubbedData);
                            return {
                                ...result,
                                [key]: scrubbedData,
                            };
                        }
                        const single = scrubbedData.at(0);
                        return key
                            ? {
                                ...result,
                                [key]: scrubbedData
                            }
                            : single;
                    });
                };
                Object.defineProperty(this, memberName, {
                    value: wrapperFn,
                    configurable: true,
                    writable: true
                });
                return wrapperFn;
            }
        };
    };
};
//# sourceMappingURL=listings.js.map