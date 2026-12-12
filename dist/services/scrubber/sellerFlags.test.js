import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { applySellerFlagsToListing, filterIdxWithheldListings, isAvmSuppressed, isDelayedMarketingWithheld, isIdxWithheld, isInternetDisplayOptedOut, } from './sellerFlags.js';
import { resetOwnAgentIdsCache } from './soldGate.js';
describe('sellerFlags (Item 45)', () => {
    const prevOwn = process.env['OWN_LISTING_AGENT_IDS'];
    beforeEach(() => {
        process.env['OWN_LISTING_AGENT_IDS'] = '111';
        resetOwnAgentIdsCache();
    });
    afterEach(() => {
        if (prevOwn === undefined)
            delete process.env['OWN_LISTING_AGENT_IDS'];
        else
            process.env['OWN_LISTING_AGENT_IDS'] = prevOwn;
        resetOwnAgentIdsCache();
    });
    it('detects internet display opt-out from permissions', () => {
        assert.equal(isInternetDisplayOptedOut({
            permissions: { displayInternetEntireListing: 'N' },
        }), true);
    });
    it('detects internet display opt-out from raw RESO when permissions lag', () => {
        assert.equal(isInternetDisplayOptedOut({
            permissions: { displayInternetEntireListing: 'Y' },
            raw: { InternetEntireListingDisplayYN: 'False' },
        }), true);
    });
    it('withholds Delayed Marketing for non-own listings', () => {
        const listing = {
            raw: { DelayedMarketingYN: 'True' },
            agents: [{ agentId: 999 }],
        };
        assert.equal(isDelayedMarketingWithheld(listing), true);
        assert.equal(isIdxWithheld(listing), true);
    });
    it('allows Delayed Marketing on the listing broker own site', () => {
        const listing = {
            raw: { DelayedMarketingYN: 'True' },
            agents: [{ agentId: 111 }],
        };
        assert.equal(isDelayedMarketingWithheld(listing), false);
        assert.equal(isIdxWithheld(listing), false);
    });
    it('suppresses AVM when InternetAutomatedValuationDisplayYN is false', () => {
        const listing = {
            estimate: { value: 500000 },
            raw: { InternetAutomatedValuationDisplayYN: 'False' },
        };
        assert.equal(isAvmSuppressed(listing), true);
        applySellerFlagsToListing(listing);
        assert.equal(listing.estimate, undefined);
    });
    it('syncs permissions from raw address/internet flags', () => {
        const listing = {
            permissions: {
                displayInternetEntireListing: 'Y',
                displayAddressOnInternet: 'Y',
            },
            raw: {
                InternetEntireListingDisplayYN: 'False',
                InternetAddressDisplayYN: 'False',
            },
        };
        applySellerFlagsToListing(listing);
        assert.equal(listing.permissions.displayInternetEntireListing, 'N');
        assert.equal(listing.permissions.displayAddressOnInternet, 'N');
    });
    it('filters withheld listings from search arrays', () => {
        const kept = filterIdxWithheldListings([
            {
                mlsNumber: 'A1',
                permissions: { displayInternetEntireListing: 'Y' },
                raw: { DelayedMarketingYN: 'False' },
            },
            {
                mlsNumber: 'B2',
                raw: { DelayedMarketingYN: 'True' },
                agents: [{ agentId: 999 }],
            },
            {
                mlsNumber: 'C3',
                permissions: { displayInternetEntireListing: 'N' },
            },
        ]);
        assert.deepEqual(kept.map((l) => l.mlsNumber), ['A1']);
    });
});
//# sourceMappingURL=sellerFlags.test.js.map