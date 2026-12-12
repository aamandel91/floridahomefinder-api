import { effectiveClubBoundary, filterListingsToClubBoundary, resolveClubExcludeBoundary, } from './clubBoundary.js';
import { excludeNeighborhoodPatterns, excludeZips, } from './clubListingCorrections.js';
import { readClubHeadline } from './clubHeadlineStats.js';
import { dedupeListingsByAddress } from './listingAddressDedup.js';
import { isClubHomeListing } from './clubHomeInventory.js';
/**
 * Post-filter map-pin rows to in-club inventory (polygon + corrections +
 * exclusions + dedupe). Count prefers the headline written by the club
 * listings route so search totals match the club page when the pin sample
 * is capped.
 */
export function scopeMapPinsToClub(club, rows) {
    const boundary = effectiveClubBoundary({
        boundary: (club.repliersFilters?.map?.length
            ? club.repliersFilters.map
            : club.boundary),
        repliersFilters: (club.repliersFilters ?? {}),
    });
    const filtered = filterListingsToClubBoundary(rows, {
        boundary,
        excludeBoundary: resolveClubExcludeBoundary(club),
        excludeNeighborhoods: excludeNeighborhoodPatterns(club.slug),
        excludeZips: excludeZips(club.slug),
    });
    const deduped = dedupeListingsByAddress(filtered.listings.filter(isClubHomeListing));
    const headline = readClubHeadline(club.slug);
    const count = headline?.activeCount ?? deduped.length;
    return { listings: deduped, count };
}
//# sourceMappingURL=clubMapPinsScope.js.map